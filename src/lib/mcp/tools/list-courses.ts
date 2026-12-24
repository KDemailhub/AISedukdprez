import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, textResult, errorResult } from "../supabase";

export default defineTool({
  name: "list_courses",
  title: "List courses",
  description:
    "List the courses the signed-in user can access, with id, title, description and topic count.",
  inputSchema: {
    search: z.string().optional().describe("Optional case-insensitive title filter."),
    limit: z.number().int().optional().describe("Max courses to return (default 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ search, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return errorResult("Not authenticated");
    const supabase = supabaseForUser(ctx);
    let query = supabase
      .from("courses")
      .select("id, title, description, sort_order, updated_at, topics(count)")
      .eq("is_deleted", false)
      .order("sort_order", { ascending: true })
      .limit(Math.min(Math.max(limit ?? 50, 1), 200));
    if (search?.trim()) query = query.ilike("title", `%${search.trim()}%`);

    const { data, error } = await query;
    if (error) return errorResult(error.message);

    const courses = (data ?? []).map((c: any) => ({
      id: c.id,
      title: c.title,
      description: c.description,
      topicCount: c.topics?.[0]?.count ?? 0,
      updatedAt: c.updated_at,
    }));
    return textResult(courses, { courses });
  },
});
