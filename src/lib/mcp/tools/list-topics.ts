import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, textResult, errorResult } from "../supabase";

export default defineTool({
  name: "list_topics",
  title: "List topics in a course",
  description:
    "List topics of a course in presentation order, with id, title, status and podcast flags.",
  inputSchema: {
    course_id: z.string().uuid().describe("Course id returned by list_courses."),
    status: z
      .string()
      .optional()
      .describe("Optional status filter: draft or published."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ course_id, status }, ctx) => {
    if (!ctx.isAuthenticated()) return errorResult("Not authenticated");
    const supabase = supabaseForUser(ctx);
    let query = supabase
      .from("topics")
      .select("id, title, status, sort_order, podcast_mode, updated_at")
      .eq("course_id", course_id)
      .eq("is_deleted", false)
      .order("sort_order", { ascending: true });
    if (status?.trim()) query = query.eq("status", status.trim());

    const { data, error } = await query;
    if (error) return errorResult(error.message);
    const topics = data ?? [];
    return textResult(topics, { topics });
  },
});
