/**
 * Lovable AI Gateway helper. Prefer LOVABLE_API_KEY (auto-provisioned by Lovable Cloud).
 * Falls back to CUSTOM_GEMINI_API_KEY only if Lovable key is unavailable.
 */
export interface AiConfig {
  url: string;
  key: string;
  model: string;
  imageModel: string;
  isLovableGateway: boolean;
}

export function getAiConfig(preferredModel?: string): AiConfig | null {
  const lovableKey = Deno.env.get("LOVABLE_API_KEY");
  if (lovableKey) {
    return {
      url: "https://ai.gateway.lovable.dev/v1/chat/completions",
      key: lovableKey,
      model: preferredModel || "google/gemini-2.5-flash",
      imageModel: "google/gemini-2.5-flash-image",
      isLovableGateway: true,
    };
  }
  const customKey = Deno.env.get("CUSTOM_GEMINI_API_KEY");
  if (customKey) {
    return {
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      key: customKey,
      model: preferredModel || "gemini-2.5-flash",
      imageModel: "gemini-2.5-flash",
      isLovableGateway: false,
    };
  }
  return null;
}

export function aiAuthHeader(cfg: AiConfig): Record<string, string> {
  if (cfg.isLovableGateway) {
    return { "Authorization": `Bearer ${cfg.key}` };
  }
  return { "Authorization": `Bearer ${cfg.key}` };
}
