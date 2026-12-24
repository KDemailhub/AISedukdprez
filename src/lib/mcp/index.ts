import { auth, defineMcp } from "@lovable.dev/mcp-js";
import listCourses from "./tools/list-courses";
import listTopics from "./tools/list-topics";
import getTopic from "./tools/get-topic";
import searchContent from "./tools/search-content";
import listMedia from "./tools/list-media";
import createTopic from "./tools/create-topic";
import updateTopic from "./tools/update-topic";

// The OAuth issuer must be the direct Supabase host, built from the project ref
// (inlined by Vite at build time so this module stays import-safe).
const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";

export default defineMcp({
  name: "edukdprez",
  title: "eduKDPREZ",
  version: "0.1.0",
  instructions:
    "Tools for the eduKDPREZ course presentation workspace. Use `list_courses` to discover courses, " +
    "`list_topics` and `get_topic` to read presentation content, `search_content` to find material by phrase, " +
    "`list_media` to browse the media library, and `create_topic` / `update_topic` to author content. " +
    "All calls act as the signed-in user and respect their access permissions.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [listCourses, listTopics, getTopic, searchContent, listMedia, createTopic, updateTopic],
});
