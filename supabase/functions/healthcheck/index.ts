/**
 * healthcheck — uptime probe endpoint.
 *
 * Returns 200 with `{ ok: true, db: true, ts: <iso> }` when the database
 * is reachable, 503 otherwise. Safe for an external uptime monitor to
 * hit at a low rate. No auth, no rate limit, no PII.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const startedAt = Date.now();
  let dbOk = false;
  try {
    const svc = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    // Minimal HEAD-style query that doesn't touch user data.
    const { error } = await svc.from("tenants").select("id", { head: true, count: "exact" }).limit(1);
    dbOk = !error;
  } catch {
    dbOk = false;
  }

  const body = {
    ok: dbOk,
    db: dbOk,
    ts: new Date().toISOString(),
    ms: Date.now() - startedAt,
  };

  return new Response(JSON.stringify(body), {
    status: dbOk ? 200 : 503,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
