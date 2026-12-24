import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, textResult, errorResult } from "../supabase";

export default defineTool({
  name: "list_media",
  title: "List media assets",
  description:
    "List media assets in the library the signed-in user can access, optionally filtered by name or type. Types are image, video, document and model (3D).",
  inputSchema: {
    search: z.string().optional().describe("Optional case-insensitive display-name filter."),
    type: z.enum(["image", "video", "document", "model"]).optional().describe("Optional media type filter."),
    limit: z.number().int().optional().describe("Max items to return (default 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ search, type, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return errorResult("Not authenticated");
    const supabase = supabaseForUser(ctx);
    let query = supabase
      .from("media_items")
      .select("id, display_name, type, public_url, width, height, duration_seconds, created_at")
      .eq("is_deleted", false)
      .order("created_at", { ascending: false })
      .limit(Math.min(Math.max(limit ?? 50, 1), 200));
    if (search?.trim()) query = query.ilike("display_name", `%${search.trim()}%`);
    if (type?.trim()) query = query.eq("type", type.trim());

    const { data, error } = await query;
    if (error) return errorResult(error.message);
    const items = data ?? [];
    return textResult(items, { items });
  },
});
