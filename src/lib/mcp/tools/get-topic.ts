import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, textResult, errorResult } from "../supabase";

export default defineTool({
  name: "get_topic",
  title: "Get topic",
  description:
    "Fetch one topic's full content: HTML body, presenter notes, podcast script and linked media.",
  inputSchema: {
    topic_id: z.string().uuid().describe("Topic id returned by list_topics or search_content."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ topic_id }, ctx) => {
    if (!ctx.isAuthenticated()) return errorResult("Not authenticated");
    const supabase = supabaseForUser(ctx);

    const { data: topic, error } = await supabase
      .from("topics")
      .select(
        "id, course_id, title, content, presenter_notes, podcast_script, status, sort_order, podcast_mode, updated_at",
      )
      .eq("id", topic_id)
      .eq("is_deleted", false)
      .maybeSingle();
    if (error) return errorResult(error.message);
    if (!topic) return errorResult("Topic not found or not accessible.");

    const { data: links } = await supabase
      .from("topic_media")
      .select("media_id, sort_order, media_items(id, display_name, type, public_url)")
      .eq("topic_id", topic_id)
      .order("sort_order", { ascending: true });

    const media = (links ?? []).map((l: any) => ({
      id: l.media_items?.id ?? l.media_id,
      name: l.media_items?.display_name,
      type: l.media_items?.type,
      url: l.media_items?.public_url,
    }));

    const result = { ...topic, media };
    return textResult(result, { topic: result });
  },
});
