import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, textResult, errorResult } from "../supabase";

export default defineTool({
  name: "update_topic",
  title: "Update topic",
  description:
    "Update an existing topic's title, HTML content, presenter notes, podcast script or status.",
  inputSchema: {
    topic_id: z.string().uuid().describe("Topic to update."),
    title: z.string().optional().describe("New title."),
    content: z.string().optional().describe("New body HTML (replaces existing content)."),
    presenter_notes: z.string().optional().describe("New presenter notes."),
    podcast_script: z.string().optional().describe("New podcast narration script."),
    status: z.enum(["draft", "published"]).optional().describe("draft or published."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    if (!ctx.isAuthenticated()) return errorResult("Not authenticated");
    const { topic_id, ...fields } = input;
    const patch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (typeof value === "string") patch[key] = value;
    }
    if (Object.keys(patch).length === 0) return errorResult("Provide at least one field to update.");
    patch.updated_at = new Date().toISOString();

    const supabase = supabaseForUser(ctx);
    const { data, error } = await supabase
      .from("topics")
      .update(patch)
      .eq("id", topic_id)
      .eq("is_deleted", false)
      .select("id, course_id, title, status, updated_at")
      .maybeSingle();

    if (error) return errorResult(error.message);
    if (!data) return errorResult("Topic not found, or you do not have permission to edit it.");
    return textResult(data, { topic: data });
  },
});
