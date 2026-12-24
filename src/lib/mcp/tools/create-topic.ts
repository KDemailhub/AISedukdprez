import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, tenantSlugFor, textResult, errorResult } from "../supabase";

export default defineTool({
  name: "create_topic",
  title: "Create topic",
  description:
    "Create a new topic in a course as the signed-in user. Content accepts simple HTML.",
  inputSchema: {
    course_id: z.string().uuid().describe("Course the topic belongs to."),
    title: z.string().describe("Topic title."),
    content: z.string().optional().describe("Topic body as HTML."),
    presenter_notes: z.string().optional().describe("Speaker notes shown only to presenters."),
    status: z.enum(["draft", "published"]).optional().describe("draft (default) or published."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ course_id, title, content, presenter_notes, status }, ctx) => {
    if (!ctx.isAuthenticated()) return errorResult("Not authenticated");
    const userId = ctx.getUserId();
    if (!userId) return errorResult("Could not resolve the signed-in user.");
    const clean = title.trim();
    if (!clean) return errorResult("title must not be empty");

    const supabase = supabaseForUser(ctx);
    const adminName = await tenantSlugFor(supabase, userId);

    const { data: last } = await supabase
      .from("topics")
      .select("sort_order")
      .eq("course_id", course_id)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data, error } = await supabase
      .from("topics")
      .insert({
        course_id,
        title: clean,
        content: content ?? "",
        presenter_notes: presenter_notes ?? null,
        status: status?.trim() || "draft",
        sort_order: (last?.sort_order ?? -1) + 1,
        user_id: userId,
        admin_name: adminName,
      })
      .select("id, course_id, title, status, sort_order")
      .maybeSingle();

    if (error) return errorResult(error.message);
    return textResult(data, { topic: data ?? undefined });
  },
});
