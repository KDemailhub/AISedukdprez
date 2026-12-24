import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getAiConfig } from "../_shared/ai-config.ts";
import { corsHeaders, requireUser, gateAiCredit, hasAnyRole } from "../_shared/auth.ts";

// Per-call cap: each "module" chunk should comfortably fit. Big jump from the
// old 15K cap because the importer now chunks by module instead of cramming the
// whole document into a single AI call.
const MAX_TEXT_LENGTH = 60000;

function jsonResp(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function parseAiJson(content: string): any {
  // Strip markdown code fences if present, then grab the outermost {...}.
  const cleaned = content.replace(/```json\s*|\s*```/g, "");
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("No JSON found in AI response");
  return JSON.parse(match[0]);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  if (!hasAnyRole(auth.user, ["editor"])) {
    return jsonResp({ error: "Editor role required" }, 403);
  }
  const blocked = await gateAiCredit(auth.svc, auth.user.id);
  if (blocked) return blocked;

  try {
    const body = await req.json();
    const mode: "single" | "outline" | "module" = body.mode || "single";
    const text: string = body.text || "";
    const fileName: string = body.fileName || "Uploaded Document";

    if (!text || typeof text !== "string" || text.length < 50) {
      return jsonResp({ error: "Document text is too short" }, 400);
    }

    const ai = getAiConfig("google/gemini-2.5-flash");
    if (!ai) return jsonResp({ error: "No AI API key configured." }, 500);
    const model = ai.url.includes("googleapis.com") ? "gemini-2.5-flash" : ai.model;

    const truncated = text.length > MAX_TEXT_LENGTH
      ? text.substring(0, MAX_TEXT_LENGTH) + "\n[Content truncated for processing...]"
      : text;

    // -----------------------------------------------------------------------
    // Build the prompt based on mode.
    // -----------------------------------------------------------------------
    let systemPrompt: string;
    let userPrompt: string;

    if (mode === "outline") {
      // Pass 1: detect course name + ordered module list from a (small) outline.
      systemPrompt = `You are analysing a teaching document's outline.
Return ONLY valid JSON in this shape, nothing else:
{
  "courseName": "string (derive from content, not the filename)",
  "modules": [ { "name": "string", "order": 1 } ]
}
- Preserve the original module order.
- Use the module titles exactly as they appear (clean up whitespace only).
- If there is no clear module structure, return a single module named after the document subject.`;
      userPrompt = `Document: ${fileName}\n\nOutline:\n${truncated}`;
    } else if (mode === "module") {
      // Pass 2: turn ONE module's text into rich sub-topics. No artificial cap
      // — let the AI use as many topics as the source content needs.
      const moduleName: string = body.moduleName || "Module";
      systemPrompt = `You are converting one module of a teaching document into structured sub-topics for a course platform.
Read the provided module text and produce its sub-topics. Use as many topics as the source naturally contains — do not over-summarize.

For each sub-topic, produce:
- "name": short title (max 80 chars), taken from the source where possible
- "content": the FULL teaching content for that sub-topic as clean Markdown.
    * Preserve paragraphs, lists, headings, and the wording of the source.
    * Preserve "CLINICAL PEARL" / "SPEAKER NOTE" callouts as Markdown blockquotes (> **CLINICAL PEARL:** ...).
    * Remove pacing markers like "[ Pause ]" and repeating page footers.
    * Do NOT shorten or paraphrase aggressively — keep the substance.
- "summaryBullets": 2–5 short bullet points (max 200 chars each) for card previews
- "tags": 2–5 short categorisation tags

Return ONLY valid JSON in this exact shape:
{
  "topics": [
    { "name": "string", "content": "string (markdown)", "summaryBullets": ["string"], "tags": ["string"] }
  ]
}
No markdown code blocks around the JSON. Just pure JSON.`;
      userPrompt = `Module: ${moduleName}\nSource document: ${fileName}\n\nModule content:\n${truncated}`;
    } else {
      // Legacy single-shot mode (kept for back-compat with any caller that
      // hasn't migrated to the chunked flow yet).
      systemPrompt = `You are helping to convert a PDF/Word teaching document into a structured course.
Return ONLY valid JSON in this shape:
{
  "courseName": "string",
  "topics": [ { "name": "string", "summaryBullets": ["string"], "tags": ["string"] } ]
}
- Course name derived from content, not the filename
- 5–15 ordered topics
- 3–7 short bullets per topic (max 200 chars each)
- 3–5 short tags per topic
No markdown code blocks. Just JSON.`;
      userPrompt = `Document: ${fileName}\n\nContent:\n${truncated}`;
    }

    console.log(`generate-course mode=${mode} fileName=${fileName} chars=${text.length} truncated=${truncated.length}`);

    const response = await fetch(ai.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${ai.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.2,
      }),
    });

    if (response.status === 429) return jsonResp({ error: "Rate limit exceeded. Please try again in a moment." }, 429);
    if (response.status === 402) return jsonResp({ error: "AI credits exhausted." }, 402);
    if (!response.ok) {
      const errorText = await response.text();
      console.error("AI error:", response.status, errorText);
      return jsonResp({ error: "AI service error." }, 500);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) return jsonResp({ error: "No response from AI service" }, 500);

    let parsed: any;
    try {
      parsed = parseAiJson(content);
    } catch (e) {
      console.error("JSON parse error:", e, "Content:", content.substring(0, 1000));
      return jsonResp({ error: "Failed to parse AI response.", rawContent: content.substring(0, 500) }, 500);
    }

    if (mode === "outline") {
      if (!parsed.courseName || !Array.isArray(parsed.modules) || parsed.modules.length === 0) {
        return jsonResp({ error: "Invalid outline structure from AI" }, 500);
      }
      return jsonResp({ success: true, courseName: parsed.courseName, modules: parsed.modules });
    }

    if (mode === "module") {
      if (!Array.isArray(parsed.topics) || parsed.topics.length === 0) {
        return jsonResp({ error: "Invalid module structure from AI" }, 500);
      }
      return jsonResp({ success: true, topics: parsed.topics });
    }

    // single
    if (!parsed.courseName || !Array.isArray(parsed.topics)) {
      return jsonResp({ error: "Invalid course structure from AI" }, 500);
    }
    return jsonResp({ success: true, course: parsed });
  } catch (error) {
    console.error("generate-course error:", error);
    return jsonResp({ error: error instanceof Error ? error.message : "Failed to generate course" }, 500);
  }
});
