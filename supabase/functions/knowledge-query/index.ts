import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getAiConfig } from "../_shared/ai-config.ts";
import { corsHeaders, requireUser, gateAiCredit } from "../_shared/auth.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;
  const blocked = await gateAiCredit(auth.svc, auth.user.id);
  if (blocked) return blocked;

  try {
    const { question, courseId, topicId, courseIds, adminName } = await req.json();
    if (!question) {
      return new Response(JSON.stringify({ error: "Question is required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const ai = getAiConfig();
    if (!ai) throw new Error("No AI API key configured (CUSTOM_GEMINI_API_KEY or LOVABLE_API_KEY)");

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const forwardedAuth = req.headers.get("Authorization") ?? "";
    const forwardedApiKey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabase = auth.svc;

    let contextParts: string[] = [];
    const sources: Array<{ kind: string; id?: string; title: string; url?: string }> = [];
    let hasKnowledgeBase = false;

    // Determine which course IDs to query KB from
    const kbCourseIds: string[] = [];
    if (courseId) kbCourseIds.push(courseId);
    if (courseIds && Array.isArray(courseIds)) {
      for (const id of courseIds) {
        if (!kbCourseIds.includes(id)) kbCourseIds.push(id);
      }
    }

    // Fetch KB resources via course_kb_links junction table
    let kbResources: any[] = [];
    if (kbCourseIds.length > 0) {
      const { data: links } = await supabase
        .from("course_kb_links")
        .select("kb_entry_id, course_id")
        .in("course_id", kbCourseIds);

      const kbEntryIds = [...new Set((links || []).map((l: any) => l.kb_entry_id))];
      const courseByKB = new Map<string, string>();
      for (const l of (links || [])) {
        if (!courseByKB.has(l.kb_entry_id)) courseByKB.set(l.kb_entry_id, l.course_id);
      }

      if (kbEntryIds.length > 0) {
        const { data } = await supabase
          .from("knowledge_resources")
          .select("*")
          .in("id", kbEntryIds);
        kbResources = (data || []).map((r: any) => ({
          ...r,
          _linked_course_id: courseByKB.get(r.id) || r.course_id,
        }));
      }
    }

    if (adminName) {
      const linkedIds = new Set(kbResources.map((r: any) => r.id));
      const { data: adminKB } = await supabase
        .from("knowledge_resources")
        .select("*")
        .eq("admin_name", adminName)
        .limit(100);

      for (const r of (adminKB || [])) {
        if (!linkedIds.has(r.id)) {
          kbResources.push({ ...r, _linked_course_id: null });
        }
      }
    }

    if (kbResources.length > 0) {
      hasKnowledgeBase = true;

      const courseNameMap: Record<string, string> = {};
      if (kbCourseIds.length > 0) {
        const { data: courseRows } = await supabase
          .from("courses")
          .select("id, title")
          .in("id", kbCourseIds);
        for (const c of (courseRows || [])) courseNameMap[c.id] = c.title;
      }

      for (const res of kbResources) {
        const linkedCourseId = res._linked_course_id;
        const courseLabel = linkedCourseId && courseNameMap[linkedCourseId]
          ? ` [Course: ${courseNameMap[linkedCourseId]}]`
          : linkedCourseId ? "" : " [General KB]";

        if (res.resource_type === "topic") {
          const { data: topic } = await supabase.from("topics").select("title, content, podcast_script").eq("id", res.resource_id).single();
          if (topic) {
            contextParts.push(`[Topic]${courseLabel} ${topic.title}\n${topic.content || ""}\n${topic.podcast_script ? `Podcast Script: ${topic.podcast_script}` : ""}`);
            sources.push({ kind: "topic", id: res.resource_id, title: topic.title });
          }
        } else if (res.resource_type === "media") {
          const { data: media } = await supabase.from("media_items").select("name, display_name, type, public_url, storage_path").eq("id", res.resource_id).single();
          if (media) {
            const { data: tags } = await supabase.from("media_tags").select("tag").eq("media_id", res.resource_id);
            const tagList = tags?.map((t: any) => t.tag).join(", ") || "none";
            let mediaContext = `[Media]${courseLabel} ${media.display_name} (${media.type})\nTags: ${tagList}`;

            const isDocument = media.type === 'document' || media.name?.match(/\.(pdf|docx)$/i);
            if (isDocument) {
              if (res.notes && res.notes.length > 50) {
                mediaContext += `\nExtracted Content:\n${res.notes.slice(0, 2000)}`;
              } else {
                try {
                  // Private bucket: read the bytes through a signed link.
                  const { data: signed } = await supabase.storage
                    .from("media")
                    .createSignedUrl(media.storage_path, 60 * 10);
                  const fileResp = await fetch(signed?.signedUrl ?? "");
                  if (fileResp.ok) {
                    const blob = await fileResp.blob();
                    const formData = new FormData();
                    formData.append('file', blob, media.name);
                    const parseResp = await fetch(`${supabaseUrl}/functions/v1/parse-document`, {
                      method: 'POST',
                      headers: {
                        Authorization: forwardedAuth,
                        ...(forwardedApiKey ? { apikey: forwardedApiKey } : {}),
                      },
                      body: formData,
                    });
                    if (parseResp.ok) {
                      const parsed = await parseResp.json();
                      if (parsed.text && parsed.text.length > 50) {
                        const truncatedText = parsed.text.slice(0, 2000);
                        mediaContext += `\nExtracted Content:\n${truncatedText}`;
                        await supabase
                          .from("knowledge_resources")
                          .update({ notes: parsed.text.slice(0, 5000) })
                          .eq("id", res.id);
                      }
                    }
                  }
                } catch (parseErr) {
                  console.warn("Document parse for KB failed:", parseErr);
                }
              }
            }
            contextParts.push(mediaContext);
            const { data: citeSigned } = await supabase.storage
              .from("media")
              .createSignedUrl(media.storage_path, 60 * 60 * 8);
            sources.push({ kind: "media", id: res.resource_id, title: media.display_name, url: citeSigned?.signedUrl || undefined });
          }
        } else if (res.resource_type === "course") {
          const { data: refCourse } = await supabase.from("courses").select("title, description").eq("id", res.resource_id).single();
          const { data: refTopics } = await supabase.from("topics").select("title, content").eq("course_id", res.resource_id).order("sort_order", { ascending: true }).limit(20);
          if (refCourse) {
            contextParts.push(`[Cross-Reference Course]${courseLabel} ${refCourse.title}\n${refCourse.description || ""}\n\n${(refTopics || []).map((t: any) => `## ${t.title}\n${(t.content || "").slice(0, 500)}`).join("\n\n")}`);
            sources.push({ kind: "course", id: res.resource_id, title: refCourse.title });
          }
        } else if (res.resource_type === "link") {
          let linkContext = `[External Link]${courseLabel} ${res.notes || "No description"}\nURL: ${res.link_url || "(no URL)"}`;
          if (res.notes && res.notes.includes("[EXTRACTED]")) {
            linkContext += `\nExtracted Page Content:\n${res.notes.replace("[EXTRACTED]", "").trim()}`;
          } else if (res.link_url) {
            const url = res.link_url;
            const isYouTube = /youtube\.com|youtu\.be/i.test(url);
            const isSocialMedia = /facebook\.com|twitter\.com|x\.com|instagram\.com|tiktok\.com/i.test(url);
            const isAuthGated = /docs\.google\.com|drive\.google\.com|notebooklm\.google\.com/i.test(url);
            if (!isYouTube && !isSocialMedia && !isAuthGated) {
              try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 8000);
                const pageResp = await fetch(url, {
                  signal: controller.signal,
                  headers: { "User-Agent": "Mozilla/5.0 (compatible; KDBot/1.0)" },
                });
                clearTimeout(timeout);
                if (pageResp.ok) {
                  const contentType = pageResp.headers.get("content-type") || "";
                  if (contentType.includes("text/html") || contentType.includes("text/plain")) {
                    const html = await pageResp.text();
                    const text = html
                      .replace(/<script[\s\S]*?<\/script>/gi, "")
                      .replace(/<style[\s\S]*?<\/style>/gi, "")
                      .replace(/<[^>]+>/g, " ")
                      .replace(/\s+/g, " ")
                      .trim()
                      .slice(0, 3000);
                    if (text.length > 100) {
                      linkContext += `\nExtracted Page Content:\n${text}`;
                      const cachedNotes = `${res.notes || ""}\n[EXTRACTED]\n${text}`.slice(0, 5000);
                      await supabase.from("knowledge_resources").update({ notes: cachedNotes }).eq("id", res.id);
                    }
                  }
                }
              } catch (fetchErr) {
                console.warn("Link fetch failed:", fetchErr);
                linkContext += `\nNote: Could not fetch page content. The user has added this as a reference.`;
              }
            } else {
              linkContext += `\nNote: This URL requires special access — content not available to AI. The user has added this as a reference.`;
            }
          }
          contextParts.push(linkContext);
          sources.push({ kind: "link", title: res.notes?.split("\n")[0]?.slice(0, 80) || res.link_url || "External link", url: res.link_url || undefined });
        } else if (res.resource_type === "notes") {
          contextParts.push(`[User Notes]${courseLabel} ${res.notes || "(empty)"}`);
          sources.push({ kind: "notes", title: (res.notes || "User notes").slice(0, 60) });
        }
        if (res.notes && res.resource_type !== "link" && res.resource_type !== "notes" && res.resource_type !== "media") {
          contextParts.push(`Note: ${res.notes}`);
        }
      }
    }

    if (!hasKnowledgeBase) {
      if (topicId) {
        const { data: topic } = await supabase.from("topics").select("title, content, podcast_script, course_id").eq("id", topicId).single();
        if (topic) {
          const { data: course } = await supabase.from("courses").select("title").eq("id", topic.course_id).single();
          contextParts.push(`Topic: ${topic.title}\nCourse: ${course?.title || "Unknown"}\nContent:\n${topic.content || "(empty)"}\n${topic.podcast_script ? `Podcast Script:\n${topic.podcast_script}` : ""}`);
        }
      } else if (courseId) {
        const { data: course } = await supabase.from("courses").select("title, description").eq("id", courseId).single();
        const { data: topics } = await supabase.from("topics").select("title, content").eq("course_id", courseId).order("sort_order", { ascending: true }).limit(20);
        if (course && topics) contextParts.push(`Course: ${course.title}\nDescription: ${course.description || ""}\n\nTopics:\n${topics.map((t: any) => `## ${t.title}\n${t.content || "(empty)"}`).join("\n\n")}`);
      } else {
        let coursesQuery = supabase.from("courses").select("title, description").order("updated_at", { ascending: false }).limit(5);
        let topicsQuery = supabase.from("topics").select("title, content, course_id").order("updated_at", { ascending: false }).limit(15);
        if (adminName) {
          coursesQuery = coursesQuery.eq("admin_name", adminName);
          topicsQuery = topicsQuery.eq("admin_name", adminName);
        }
        const { data: courses } = await coursesQuery;
        const { data: topics } = await topicsQuery;
        if (courses && topics) contextParts.push(`Available Courses:\n${courses.map((c: any) => `- ${c.title}: ${c.description || ""}`).join("\n")}\n\nRecent Topics:\n${topics.map((t: any) => `## ${t.title}\n${(t.content || "").slice(0, 500)}`).join("\n\n")}`);
      }
    }

    const kbLabel = hasKnowledgeBase ? "CURATED KNOWLEDGE BASE" : "KNOWLEDGE BASE CONTEXT";
    const multiCourseNote = kbCourseIds.length > 1 ? "\nNote: This knowledge base spans multiple courses. Label your answers by course when relevant." : "";
    const systemPrompt = `You are "KD", the AI knowledge assistant for an educational content platform called inKD. You have access to the user's ${kbLabel.toLowerCase()} (courses, topics, media references, external links, and content). Answer questions using this context. Be concise, accurate, and helpful. If the answer isn't in the knowledge base, say so honestly. When referencing media, mention their tags so users can find them. When external links are in the knowledge base, mention them and recommend the user check them for more details when relevant.${multiCourseNote}

${kbLabel}:
${contextParts.join("\n\n---\n\n")}`;

    const response = await fetch(ai.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${ai.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: ai.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: question },
        ],
        stream: true,
      }),
    });

    if (!response.ok) {
      if (response.status === 429) return new Response(JSON.stringify({ error: "Rate limit exceeded." }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (response.status === 402) return new Response(JSON.stringify({ error: "AI credits exhausted." }), { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const t = await response.text();
      console.error("AI error:", response.status, t);
      return new Response(JSON.stringify({ error: "AI service error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Prepend a sources frame (non-OpenAI shape) before the AI SSE stream
    const sourcesFrame = `data: ${JSON.stringify({ sources })}\n\n`;
    const encoder = new TextEncoder();
    const merged = new ReadableStream({
      async start(controller) {
        controller.enqueue(encoder.encode(sourcesFrame));
        const reader = response.body!.getReader();
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            controller.enqueue(value);
          }
        } finally {
          controller.close();
        }
      },
    });
    return new Response(merged, { headers: { ...corsHeaders, "Content-Type": "text/event-stream" } });
  } catch (e) {
    console.error("knowledge-query error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
