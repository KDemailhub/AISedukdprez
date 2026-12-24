/**
 * TwoFactorSection — self-service TOTP enrolment (authenticator app).
 * Uses the built-in auth MFA API: enroll → challenge → verify.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToastContext } from '@/hooks/useToast.tsx';
import { ShieldCheck, Loader2, Trash2, Plus } from 'lucide-react';

interface Factor { id: string; friendly_name?: string | null; status: string }

export function TwoFactorSection() {
  const { addToast } = useToastContext();
  const [factors, setFactors] = useState<Factor[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [pending, setPending] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (!error) setFactors(((data?.totp ?? []) as any[]).map(f => ({ id: f.id, friendly_name: f.friendly_name, status: f.status })));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const startEnroll = async () => {
    setEnrolling(true);
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `Authenticator ${new Date().toLocaleDateString()}`,
    });
    setEnrolling(false);
    if (error || !data) { addToast(error?.message || 'Could not start enrolment', 'error'); return; }
    setPending({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    setCode('');
  };

  const confirmEnroll = async () => {
    if (!pending || code.trim().length < 6) return;
    setVerifying(true);
    const { data: ch, error: chErr } = await supabase.auth.mfa.challenge({ factorId: pending.factorId });
    if (chErr || !ch) { setVerifying(false); addToast(chErr?.message || 'Challenge failed', 'error'); return; }
    const { error } = await supabase.auth.mfa.verify({ factorId: pending.factorId, challengeId: ch.id, code: code.trim() });
    setVerifying(false);
    if (error) { addToast('That code was not accepted — try the next one', 'error'); return; }
    addToast('Two-factor authentication enabled', 'success');
    setPending(null); setCode('');
    load();
  };

  const removeFactor = async (id: string) => {
    const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
    if (error) addToast(error.message, 'error');
    else { addToast('Authenticator removed', 'success'); load(); }
  };

  const cancelPending = async () => {
    if (pending) await supabase.auth.mfa.unenroll({ factorId: pending.factorId }).catch(() => {});
    setPending(null); setCode('');
    load();
  };

  const verified = factors.filter(f => f.status === 'verified');

  return (
    <section>
      <div className="flex items-center gap-2 mb-3 text-sm font-medium text-muted-foreground">
        <ShieldCheck className="h-4 w-4" /> Two-factor authentication
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Checking…</div>
      ) : pending ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Scan this with your authenticator app, then enter the 6-digit code.</p>
          <img src={pending.qr} alt="Authenticator QR code" className="h-44 w-44 rounded-lg bg-background p-2 border border-border/50" />
          <div className="text-xs text-muted-foreground break-all">
            Manual key: <span className="font-mono text-foreground">{pending.secret}</span>
          </div>
          <input
            value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            placeholder="123456"
            className="w-full px-3 py-2 rounded-lg bg-muted border border-border/50 text-sm tracking-[0.4em] font-mono min-h-[44px]"
          />
          <div className="flex gap-2">
            <button onClick={confirmEnroll} disabled={verifying || code.length < 6}
              className="flex-1 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]">
              {verifying && <Loader2 className="h-4 w-4 animate-spin" />} Verify &amp; enable
            </button>
            <button onClick={cancelPending} className="px-4 py-2.5 rounded-lg border border-border text-sm min-h-[44px]">Cancel</button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {verified.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not enabled. Add an authenticator app to require a 6-digit code at sign-in.</p>
          ) : (
            <ul className="space-y-2">
              {verified.map(f => (
                <li key={f.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-muted/50 border border-border/50">
                  <span className="text-sm truncate">{f.friendly_name || 'Authenticator'}</span>
                  <button onClick={() => removeFactor(f.id)} className="p-2 rounded-lg text-destructive hover:bg-destructive/10" title="Remove">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button onClick={startEnroll} disabled={enrolling}
            className="w-full py-2.5 rounded-lg border border-border text-sm font-medium hover:bg-muted disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]">
            {enrolling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add authenticator app
          </button>
        </div>
      )}
    </section>
  );
}