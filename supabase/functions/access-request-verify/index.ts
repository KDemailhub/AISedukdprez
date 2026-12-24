// Public endpoint: verify the 6-digit OTP previously issued by
// `access-request-otp` and promote the row to `pending_review` so a
// super-admin can grant access from the dashboard.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';

const BodySchema = z.object({
  request_id: z.string().uuid(),
  otp: z.string().trim().regex(/^\d{6}$/),
});

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return new Response(JSON.stringify({ error: 'Invalid input' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  const { data: row, error } = await admin
    .from('access_requests')
    .select('id, otp_hash, otp_expires_at, otp_attempts, status')
    .eq('id', parsed.data.request_id)
    .maybeSingle();

  if (error || !row) {
    return new Response(JSON.stringify({ error: 'Request not found' }), {
      status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (row.status !== 'pending_otp') {
    return new Response(JSON.stringify({ error: 'This request is no longer awaiting verification' }), {
      status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (row.otp_attempts >= 6) {
    await admin.from('access_requests').update({ status: 'expired' }).eq('id', row.id);
    return new Response(JSON.stringify({ error: 'Too many attempts. Please start over.' }), {
      status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!row.otp_expires_at || new Date(row.otp_expires_at).getTime() < Date.now()) {
    await admin.from('access_requests').update({ status: 'expired' }).eq('id', row.id);
    return new Response(JSON.stringify({ error: 'This code has expired. Please request a new one.' }), {
      status: 410, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const hash = await sha256Hex(parsed.data.otp);
  if (hash !== row.otp_hash) {
    await admin
      .from('access_requests')
      .update({ otp_attempts: (row.otp_attempts ?? 0) + 1 })
      .eq('id', row.id);
    return new Response(JSON.stringify({ error: 'Incorrect code' }), {
      status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  await admin
    .from('access_requests')
    .update({
      status: 'pending_review',
      verified_at: new Date().toISOString(),
      otp_hash: null,
      otp_expires_at: null,
    })
    .eq('id', row.id);

  return new Response(JSON.stringify({ ok: true }), {
    status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});