// Shared native-JWT auth + AI credit gate for inKD edge functions.
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "*",
};

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function unauthorized(msg = "Unauthorized") {
  return jsonResponse({ error: msg }, 401);
}

export function serviceClient(): SupabaseClient {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

export interface AuthedUser {
  id: string;
  email?: string;
  tenantSlug: string | null;
  roles: string[];
  isSuperAdmin: boolean;
  aiCreditsLimit: number | null;
}

/**
 * Validates the caller's Supabase JWT and returns user identity + roles + tenant.
 * Use in every edge function instead of the legacy license-token flow.
 */
export async function requireUser(req: Request): Promise<
  { ok: true; user: AuthedUser; svc: SupabaseClient } | { ok: false; response: Response }
> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return { ok: false, response: unauthorized("Missing bearer token") };
  }
  const jwt = authHeader.slice("Bearer ".length).trim();

  const svc = serviceClient();
  const { data, error } = await svc.auth.getUser(jwt);
  if (error || !data?.user) {
    return { ok: false, response: unauthorized("Invalid session") };
  }
  const uid = data.user.id;

  const [{ data: profile }, { data: roleRows }] = await Promise.all([
    svc.from("profiles").select("tenant_id, ai_credits_limit").eq("user_id", uid).maybeSingle(),
    svc.from("user_roles").select("role").eq("user_id", uid),
  ]);

  let tenantSlug: string | null = null;
  if (profile?.tenant_id) {
    const { data: t } = await svc.from("tenants").select("slug").eq("id", profile.tenant_id).maybeSingle();
    tenantSlug = t?.slug ?? null;
  }

  const roles = (roleRows ?? []).map((r: any) => r.role as string);
  return {
    ok: true,
    svc,
    user: {
      id: uid,
      email: data.user.email ?? undefined,
      tenantSlug,
      roles,
      isSuperAdmin: roles.includes("super_admin"),
      aiCreditsLimit: profile?.ai_credits_limit ?? null,
    },
  };
}

/**
 * Server-side AI credit check + per-minute rate limit + increment.
 * Returns 402 when over monthly limit, 429 when over per-minute rate limit,
 * or null when the caller is allowed to proceed.
 */
export async function gateAiCredit(
  svc: SupabaseClient,
  userId: string,
  action = "ai_call",
  perMinute = 20,
): Promise<Response | null> {
  const { data: rl } = await svc.rpc("check_rate_limit", {
    _uid: userId,
    _action: action,
    _max_per_minute: perMinute,
  });
  if (rl === false) {
    return jsonResponse(
      { error: `Too many AI requests — slow down (limit ${perMinute}/min).` },
      429,
    );
  }

  const { data, error } = await svc.rpc("check_and_increment_ai_usage", { _uid: userId });
  if (error) {
    console.error("gateAiCredit error:", error);
    return null; // fail-open on infra error; do not block users
  }
  if (data && data.allowed === false) {
    return jsonResponse(
      { error: `Monthly AI credit limit reached (${data.used}/${data.limit}). Contact your administrator.` },
      402,
    );
  }
  return null;
}

export function hasAnyRole(user: AuthedUser, roles: string[]): boolean {
  if (user.isSuperAdmin) return true;
  return roles.some((r) => user.roles.includes(r));
}
