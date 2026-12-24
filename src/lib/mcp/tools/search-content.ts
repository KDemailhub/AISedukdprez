import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, textResult, errorResult } from "../supabase";

export default defineTool({
  name: "search_content",
  title: "Search courses and topics",
  description:
    "Search accessible course titles and topic titles/content for a phrase and return matching records.",
  inputSchema: {
    query: z.string().describe("Text to search for."),
    limit: z.number().int().optional().describe("Max results per kind (default 20)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ query, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return errorResult("Not authenticated");
    const q = query.trim();
    if (!q) return errorResult("query must not be empty");
    const supabase = supabaseForUser(ctx);
    const cap = Math.min(Math.max(limit ?? 20, 1), 100);
    const pattern = `%${q}%`;

    const [courses, topics] = await Promise.all([
      supabase
        .from("courses")
        .select("id, title, description")
        .eq("is_deleted", false)
        .or(`title.ilike.${pattern},description.ilike.${pattern}`)
        .limit(cap),
      supabase
        .from("topics")
        .select("id, course_id, title, status, content")
        .eq("is_deleted", false)
        .or(`title.ilike.${pattern},content.ilike.${pattern}`)
        .limit(cap),
    ]);

    if (courses.error) return errorResult(courses.error.message);
    if (topics.error) return errorResult(topics.error.message);

    const results = {
      courses: courses.data ?? [],
      topics: (topics.data ?? []).map((t: any) => ({
        id: t.id,
        course_id: t.course_id,
        title: t.title,
        status: t.status,
        excerpt: String(t.content ?? "")
          .replace(/<[^>]*>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 300),
      })),
    };
    return textResult(results, results);
  },
});
