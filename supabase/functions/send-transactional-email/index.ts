// Sends an admin-managed email template (stored in `email_templates`) through
// the managed email service, and records the outcome in `email_outbox`.
// The outbox is a delivery LOG, not a queue — nothing polls it.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { EmailAPIError, sendLovableEmail } from 'npm:@lovable.dev/email-js@0.1.0';
import { FROM_ADDRESS, SENDER_DOMAIN } from '../_shared/transactional-email-templates/sender-config.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

interface Body {
  templateKey: string;
  toEmail: string;
  data?: Record<string, unknown>;
  tenantId?: string | null;
}

function renderTemplate(tpl: string, data: Record<string, unknown>): string {
  return tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, key: string) => {
    const v = key.split('.').reduce<any>((acc, k) => (acc == null ? acc : acc[k]), data);
    return v == null ? '' : String(v);
  });
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401);

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Authenticate + require super_admin.
    const { data: authData, error: authErr } = await admin.auth.getUser(
      authHeader.slice('Bearer '.length).trim(),
    );
    if (authErr || !authData?.user) return json({ error: 'Unauthorized' }, 401);
    const { data: roleRows } = await admin
      .from('user_roles').select('role').eq('user_id', authData.user.id);
    const isSuperAdmin = (roleRows ?? []).some((r: any) => r.role === 'super_admin');
    if (!isSuperAdmin) return json({ error: 'Forbidden — super admin only' }, 403);

    const body = (await req.json()) as Body;
    if (!body?.templateKey || !body?.toEmail) {
      return json({ error: 'templateKey and toEmail are required' }, 400);
    }

    // Resolve template: prefer tenant-specific, fall back to global (tenant_id IS NULL).
    const { data: tpl } = await admin
      .from('email_templates')
      .select('subject, body_html, enabled, tenant_id')
      .eq('template_key', body.templateKey)
      .in('tenant_id', [body.tenantId ?? null, null])
      .order('tenant_id', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (!tpl) return json({ error: `Template '${body.templateKey}' not found` }, 404);
    if (!tpl.enabled) return json({ sent: false, reason: 'template_disabled' }, 200);

    const data = body.data ?? {};
    const subject = renderTemplate(tpl.subject, data);
    const html = renderTemplate(tpl.body_html, data);

    // Log row first so its id can seed the idempotency key.
    const { data: row, error: insErr } = await admin
      .from('email_outbox')
      .insert({
        tenant_id: body.tenantId ?? null,
        template_key: body.templateKey,
        to_email: body.toEmail,
        subject,
        body_html: html,
        payload: data,
        status: 'sending',
      })
      .select('id')
      .single();
    if (insErr) throw insErr;

    const finish = async (status: string, lastError: string | null) => {
      await admin.from('email_outbox')
        .update({ status, last_error: lastError, attempts: 1 })
        .eq('id', row.id);
    };

    try {
      await sendLovableEmail(
        {
          to: body.toEmail,
          from: FROM_ADDRESS,
          sender_domain: SENDER_DOMAIN,
          subject,
          html,
          text: htmlToText(html),
          purpose: 'transactional',
          label: body.templateKey,
          idempotency_key: `outbox-${row.id}`,
        },
        { apiKey: Deno.env.get('LOVABLE_API_KEY')!, sendUrl: Deno.env.get('LOVABLE_SEND_URL') },
      );
    } catch (error) {
      if (error instanceof EmailAPIError && error.code === 'recipient_suppressed') {
        await finish('suppressed', 'Recipient is suppressed (bounced, complained or unsubscribed)');
        return json({ sent: false, reason: 'recipient_suppressed', id: row.id }, 200);
      }
      const msg = error instanceof Error ? error.message : String(error);
      await finish('failed', msg);
      if (error instanceof EmailAPIError && error.status === 429) {
        const wait = error.retryAfterSeconds ?? 60;
        return json({ sent: false, reason: 'rate_limited', retryAfterSeconds: wait, id: row.id }, 429);
      }
      return json({ sent: false, reason: 'failed', error: msg, id: row.id }, 502);
    }

    await finish('sent', null);
    return json({ sent: true, id: row.id }, 200);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[send-transactional-email] failed', msg);
    return json({ error: msg }, 500);
  }
});
