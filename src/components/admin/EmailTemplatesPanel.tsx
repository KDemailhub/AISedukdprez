/**
 * EmailTemplatesPanel — super-admin CRUD for `email_templates` and a
 * read-only log of recent sends. Delivery is performed synchronously by the
 * `send-transactional-email` edge function; `email_outbox` records outcomes.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Plus, Trash2, Save, Send, RefreshCw } from 'lucide-react';
import { EmptyState } from '@/components/ui/empty-state';

interface Template {
  id: string;
  template_key: string;
  trigger_event: string;
  subject: string;
  body_html: string;
  enabled: boolean;
  tenant_id: string | null;
}

interface OutboxRow {
  id: string;
  template_key: string;
  to_email: string;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
}

const EVENTS = ['access_granted', 'access_revoked', 'course_shared', 'otp_request', 'custom'];

export function EmailTemplatesPanel() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [outbox, setOutbox] = useState<OutboxRow[]>([]);
  const [editing, setEditing] = useState<Template | null>(null);
  const [loading, setLoading] = useState(true);
  const [testEmail, setTestEmail] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const [tRes, oRes] = await Promise.all([
      (supabase as any).from('email_templates').select('*').order('template_key'),
      (supabase as any).from('email_outbox').select('id,template_key,to_email,status,attempts,last_error,created_at').order('created_at', { ascending: false }).limit(20),
    ]);
    setTemplates((tRes.data ?? []) as Template[]);
    setOutbox((oRes.data ?? []) as OutboxRow[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!editing) return;
    const payload = { ...editing };
    if (payload.id) {
      await (supabase as any).from('email_templates').update({
        template_key: payload.template_key,
        trigger_event: payload.trigger_event,
        subject: payload.subject,
        body_html: payload.body_html,
        enabled: payload.enabled,
      }).eq('id', payload.id);
    } else {
      await (supabase as any).from('email_templates').insert({
        template_key: payload.template_key,
        trigger_event: payload.trigger_event,
        subject: payload.subject,
        body_html: payload.body_html,
        enabled: payload.enabled,
      });
    }
    setEditing(null);
    void load();
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this template?')) return;
    await (supabase as any).from('email_templates').delete().eq('id', id);
    void load();
  };

  const sendTest = async (tpl: Template) => {
    if (!testEmail) { alert('Enter a test recipient email first'); return; }
    const { data, error } = await supabase.functions.invoke('send-transactional-email', {
      body: { templateKey: tpl.template_key, toEmail: testEmail, data: { name: 'Test User' } },
    });
    const res = data as { sent?: boolean; reason?: string; error?: string; retryAfterSeconds?: number } | null;
    if (res?.sent) alert(`Sent to ${testEmail}`);
    else if (res?.reason === 'recipient_suppressed') alert('Not sent — this recipient is suppressed (bounced, complained or unsubscribed).');
    else if (res?.reason === 'template_disabled') alert('Not sent — this template is disabled.');
    else if (res?.reason === 'rate_limited') alert(`Rate limited — try again in ${res.retryAfterSeconds ?? 60}s.`);
    else alert(`Failed: ${res?.error ?? error?.message ?? 'Unknown error'}`);
    void load();
  };

  if (loading) return <div className="text-sm text-muted-foreground">Loading templates…</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">Email templates</h3>
          <p className="text-xs text-muted-foreground">Placeholders use <code>{'{{name}}'}</code> syntax. Enqueued sends appear in the outbox below.</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={load}><RefreshCw className="h-3.5 w-3.5 mr-1" />Refresh</Button>
          <Button size="sm" onClick={() => setEditing({ id: '', template_key: 'new_template', trigger_event: 'custom', subject: 'Subject', body_html: '<p>Hello {{name}}</p>', enabled: true, tenant_id: null })}>
            <Plus className="h-3.5 w-3.5 mr-1" />New template
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Label className="text-xs">Test recipient:</Label>
        <Input value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="you@example.com" className="h-8 max-w-xs text-xs" />
      </div>

      {templates.length === 0 ? (
        <EmptyState title="No templates yet" description="Create one to start dispatching app emails." />
      ) : (
        <div className="rounded-xl border border-border/40 divide-y divide-border/40">
          {templates.map((t) => (
            <div key={t.id} className="p-3 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate">{t.template_key} <span className="text-xs text-muted-foreground">· {t.trigger_event}</span></div>
                <div className="text-xs text-muted-foreground truncate">{t.subject}</div>
              </div>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${t.enabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-muted text-muted-foreground'}`}>{t.enabled ? 'enabled' : 'disabled'}</span>
              <Button size="sm" variant="ghost" onClick={() => sendTest(t)} title="Send test"><Send className="h-3.5 w-3.5" /></Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(t)}>Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => remove(t.id)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className="rounded-xl border border-primary/40 p-4 space-y-3 bg-card">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Template key</Label>
              <Input value={editing.template_key} onChange={(e) => setEditing({ ...editing, template_key: e.target.value })} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Trigger event</Label>
              <select value={editing.trigger_event} onChange={(e) => setEditing({ ...editing, trigger_event: e.target.value })} className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs">
                {EVENTS.map((ev) => <option key={ev} value={ev}>{ev}</option>)}
              </select>
            </div>
            <div className="space-y-1 flex items-end">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={editing.enabled} onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })} />
                Enabled
              </label>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Subject</Label>
            <Input value={editing.subject} onChange={(e) => setEditing({ ...editing, subject: e.target.value })} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Body (HTML)</Label>
            <Textarea value={editing.body_html} onChange={(e) => setEditing({ ...editing, body_html: e.target.value })} rows={8} className="text-xs font-mono" />
          </div>
          <div className="flex gap-2 justify-end">
            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            <Button size="sm" onClick={save}><Save className="h-3.5 w-3.5 mr-1" />Save</Button>
          </div>
        </div>
      )}

      <div>
        <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-2">Recent sends</h4>
        {outbox.length === 0 ? (
          <div className="text-xs text-muted-foreground">No emails sent yet.</div>
        ) : (
          <div className="rounded-xl border border-border/40 divide-y divide-border/40 overflow-hidden">
            {outbox.map((o) => (
              <div key={o.id} className="px-3 py-2 flex items-center gap-3 text-xs">
                <span className="font-medium truncate flex-1">{o.template_key} → {o.to_email}</span>
                <span
                  title={o.last_error ?? undefined}
                  className={`px-2 py-0.5 rounded-full ${o.status === 'sent' ? 'bg-emerald-500/15 text-emerald-400' : o.status === 'failed' ? 'bg-destructive/15 text-destructive' : o.status === 'suppressed' ? 'bg-amber-500/15 text-amber-500' : 'bg-muted text-muted-foreground'}`}
                >{o.status}</span>
                <span className="text-muted-foreground whitespace-nowrap">{new Date(o.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}