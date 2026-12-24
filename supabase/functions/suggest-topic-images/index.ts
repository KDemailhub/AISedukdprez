import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getAiConfig } from "../_shared/ai-config.ts";
import { corsHeaders, requireUser, gateAiCredit, hasAnyRole } from "../_shared/auth.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  if (!hasAnyRole(auth.user, ["editor", "media"])) {
    return new Response(JSON.stringify({ error: "Editor or media role required" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const blocked = await gateAiCredit(auth.svc, auth.user.id);
  if (blocked) return blocked;

  try {
    const { topicTitle, courseTitle, mode = "suggest", sourceImageUrl, adminName } = await req.json();

    if (!topicTitle || typeof topicTitle !== "string") {
      return new Response(JSON.stringify({ error: "Topic title is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const ai = getAiConfig();
    if (!ai) {
      return new Response(JSON.stringify({ error: "AI service not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const supabase = auth.svc;

    // Search existing library
    const searchTerms = topicTitle.toLowerCase().split(/\s+/).filter(t => t.length > 2);
    let mediaQuery = supabase.from("media_items").select("id, display_name, storage_path, type").eq("type", "image");
    if (adminName) mediaQuery = mediaQuery.eq("admin_name", adminName);
    const { data: mediaItems, error: mediaError } = await mediaQuery;
    const { data: mediaTags } = await supabase.from("media_tags").select("media_id, tag");

    let libraryMatches: Array<{ id: string; display_name: string; url: string; matchScore: number }> = [];

    if (!mediaError && mediaItems) {
      const tagsByMediaId = new Map<string, string[]>();
      mediaTags?.forEach(t => {
        const existing = tagsByMediaId.get(t.media_id) || [];
        existing.push(t.tag.toLowerCase());
        tagsByMediaId.set(t.media_id, existing);
      });

      const ranked = mediaItems
        .map(item => {
          let score = 0;
          const displayNameLower = item.display_name.toLowerCase();
          const tags = tagsByMediaId.get(item.id) || [];
          searchTerms.forEach(term => {
            if (displayNameLower.includes(term)) score += 3;
            if (tags.some(tag => tag.includes(term))) score += 2;
          });
          if (courseTitle) {
            const courseTerms = courseTitle.toLowerCase().split(/\s+/).filter((t: string) => t.length > 2);
            courseTerms.forEach((term: string) => { if (tags.some(tag => tag.includes(term))) score += 1; });
          }
          return { id: item.id, display_name: item.display_name, storage_path: item.storage_path, matchScore: score };
        })
        .filter(m => m.matchScore > 0)
        .sort((a, b) => b.matchScore - a.matchScore)
        .slice(0, 8);

      // The bucket is private: hand back short-lived signed links.
      const { data: signed } = await supabase.storage
        .from("media")
        .createSignedUrls(ranked.map(r => r.storage_path), 60 * 60 * 8);
      libraryMatches = ranked.map((r, i) => ({
        id: r.id,
        display_name: r.display_name,
        url: signed?.[i]?.signedUrl ?? "",
        matchScore: r.matchScore,
      }));

    }

    const errorResponse = (msg: string, status: number) => new Response(
      JSON.stringify({ error: msg, libraryMatches }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    // Image variation mode
    if (mode === "variation" && sourceImageUrl) {
      const variationPrompt = `Create a variation of this image, reimagined for an educational presentation about "${topicTitle}"${courseTitle ? ` in the context of "${courseTitle}"` : ""}. Keep the core visual concept but enhance it for educational use.`;

      const response = await fetch(ai.url, {
        method: "POST",
        headers: { "Authorization": `Bearer ${ai.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: ai.imageModel || ai.model,
          messages: [{ role: "user", content: [{ type: "text", text: variationPrompt }, { type: "image_url", image_url: { url: sourceImageUrl } }] }],
          modalities: ["image", "text"],
        }),
      });

      if (!response.ok) {
        if (response.status === 429) return errorResponse("Rate limit exceeded", 429);
        if (response.status === 402) return errorResponse("AI credits exhausted", 402);
        return errorResponse("Image variation failed", 500);
      }

      const data = await response.json();
      const generatedImage = data.choices?.[0]?.message?.images?.[0]?.image_url?.url;
      return new Response(JSON.stringify({ success: true, libraryMatches, generatedImage: generatedImage || null, message: generatedImage ? "Variation created" : "No image generated" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Image generation mode
    if (mode === "generate") {
      const imagePrompt = `Educational illustration for a course topic about "${topicTitle}"${courseTitle ? ` in the context of "${courseTitle}"` : ""}. Professional, clean, modern educational style. Ultra high resolution.`;

      const response = await fetch(ai.url, {
        method: "POST",
        headers: { "Authorization": `Bearer ${ai.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: ai.imageModel || ai.model,
          messages: [{ role: "user", content: imagePrompt }],
          modalities: ["image", "text"],
        }),
      });

      if (!response.ok) {
        if (response.status === 429) return errorResponse("Rate limit exceeded", 429);
        if (response.status === 402) return errorResponse("AI credits exhausted", 402);
        return errorResponse("Image generation failed", 500);
      }

      const data = await response.json();
      const generatedImage = data.choices?.[0]?.message?.images?.[0]?.image_url?.url;
      return new Response(JSON.stringify({ success: true, libraryMatches, generatedImage: generatedImage || null, message: generatedImage ? "Image generated" : "No image generated" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Default: keyword suggestions
    const response = await fetch(ai.url, {
      method: "POST",
      headers: { "Authorization": `Bearer ${ai.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: ai.model,
        messages: [
          { role: "system", content: "You are a helpful assistant that suggests relevant image search keywords for educational topics. Respond with JSON only." },
          { role: "user", content: `Suggest 5 image search keywords for an educational topic: "${topicTitle}"${courseTitle ? ` (part of course: "${courseTitle}")` : ""}. Return as JSON: {"keywords": ["keyword1", "keyword2", ...], "description": "brief description of ideal image"}` },
        ],
        max_tokens: 200,
        temperature: 0.5,
      }),
    });

    let suggestions = { keywords: [], description: "" };
    if (response.ok) {
      const data = await response.json();
      const content = data.choices?.[0]?.message?.content || "";
      try {
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) suggestions = JSON.parse(jsonMatch[0]);
      } catch { console.error("[suggest-topic-images] Failed to parse AI suggestions"); }
    }

    return new Response(JSON.stringify({ success: true, libraryMatches, suggestions }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    console.error("[suggest-topic-images] Error:", error);
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "Failed to suggest images" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
