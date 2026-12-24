import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getAiConfig } from "../_shared/ai-config.ts";
import { corsHeaders, requireUser, gateAiCredit, hasAnyRole } from "../_shared/auth.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  if (!hasAnyRole(auth.user, ["editor"])) {
    return new Response(JSON.stringify({ error: "Editor role required" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const blocked = await gateAiCredit(auth.svc, auth.user.id);
  if (blocked) return blocked;

  try {
    const { topicTitle, courseTitle, existingContent } = await req.json();

    if (!topicTitle || typeof topicTitle !== 'string') {
      return new Response(
        JSON.stringify({ error: "Topic title is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const ai = getAiConfig();
    if (!ai) {
      return new Response(
        JSON.stringify({ error: "AI service not configured. Set CUSTOM_GEMINI_API_KEY or LOVABLE_API_KEY." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`Generating content for topic: "${topicTitle}" in course: "${courseTitle}" using ${ai.url}`);

    const systemPrompt = `You are a helpful course content creator specializing in educational materials.
Generate clear, structured, educational content based on the topic provided.
Use HTML formatting with semantic tags: <p>, <h3>, <h4>, <ul>, <li>, <ol>, <strong>, <em>.
Keep content concise but informative. Use bullet points and clear headings.
Focus on key concepts, explanations, and practical applications.
Do not include the topic title as a heading since it's already shown.`;

    const userPrompt = existingContent 
      ? `Expand and improve this existing content for the topic "${topicTitle}"${courseTitle ? ` in the course "${courseTitle}"` : ''}:\n\nExisting content:\n${existingContent}\n\nPlease enhance this content while keeping the same structure and adding more detail.`
      : `Write educational content for a topic titled "${topicTitle}"${courseTitle ? ` in the course "${courseTitle}"` : ''}.\n\nInclude:\n- A brief introduction explaining the topic\n- Key concepts as bullet points\n- Practical examples or applications where relevant\n- A summary of main takeaways`;

    const response = await fetch(ai.url, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${ai.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: ai.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        max_tokens: 1000,
        temperature: 0.7,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("AI error:", response.status, errorText);
      
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limit exceeded. Please try again in a moment." }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "AI credits exhausted. Please add credits to continue." }),
          { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      
      return new Response(JSON.stringify({ error: "AI service error. Please try again." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;

    if (!content) {
      return new Response(JSON.stringify({ error: "No content generated" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(
      JSON.stringify({ success: true, content: content.trim() }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Generate topic content error:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Failed to generate content" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
