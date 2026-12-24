// Public endpoint: accept a new access-request form + issue a 6-digit OTP.
// The OTP is hashed before storage. Rate-limited by email (5 per hour).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3.23.8';
import { sendTemplateEmail } from '../_shared/transactional-email-templates/send-email.ts';

const BodySchema = z.object({
  first_name: z.string().trim().min(1).max(80),
  last_name: z.string().trim().min(1).max(80),
  designation: z.string().trim().min(1).max(120),
  address: z.string().trim().min(1).max(500),
  pin_code: z.string().trim().min(3).max(20),
  mobile: z.string().trim().min(6).max(20),
  email: z.string().trim().email().max(255).transform((s) => s.toLowerCase()),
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
    return new Response(JSON.stringify({ error: parsed.error.flatten().fieldErrors }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const form = parsed.data;

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  // Rate limit: max 5 requests per email per hour.
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await admin
    .from('access_requests')
    .select('id', { count: 'exact', head: true })
    .eq('email', form.email)
    .gte('created_at', oneHourAgo);
  if ((count ?? 0) >= 5) {
    return new Response(JSON.stringify({ error: 'Too many requests. Please try again later.' }), {
      status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Reject if the email is already an active account.
  const { data: existingProfile } = await admin
    .from('profiles').select('user_id').eq('email', form.email).maybeSingle();
  if (existingProfile) {
    return new Response(JSON.stringify({ error: 'An account already exists for this email. Please sign in instead.' }), {
      status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const otp = String(Math.floor(100000 + Math.random() * 900000));
  const otpHash = await sha256Hex(otp);
  const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;

  const { data: row, error: insErr } = await admin
    .from('access_requests')
    .insert({
      ...form,
      otp_hash: otpHash,
      otp_expires_at: expires,
      status: 'pending_otp',
      requester_ip: ip,
    })
    .select('id')
    .single();

  if (insErr || !row) {
    console.error('[access-request-otp] insert failed', insErr);
    return new Response(JSON.stringify({ error: 'Could not record request' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    await sendTemplateEmail('access-otp', form.email, {
      idempotencyKey: `access-otp-${row.id}`,
      templateData: { firstName: form.first_name, otp, expiresIn: '10 minutes' },
    });
  } catch (e) {
    console.error('[access-request-otp] email send failed', e instanceof Error ? e.message : String(e));
  }

  return new Response(JSON.stringify({ request_id: row.id, expires_at: expires }), {
    status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});