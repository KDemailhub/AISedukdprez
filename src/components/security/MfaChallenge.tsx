/**
 * MfaChallenge — shown after password/OAuth sign-in when the account has a
 * verified authenticator but the session is still at assurance level 1.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { BrandLogo } from '@/components/BrandLogo';
import { Loader2, ShieldCheck, AlertCircle, LogOut } from 'lucide-react';

export function MfaChallenge({ onVerified }: { onVerified: () => void }) {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.mfa.listFactors();
      const first = (data?.totp ?? []).find((f: any) => f.status === 'verified');
      setFactorId(first?.id ?? null);
    })();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true); setError('');
    const { data: ch, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
    if (chErr || !ch) { setBusy(false); setError(chErr?.message || 'Could not start verification'); return; }
    const { error: vErr } = await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code: code.trim() });
    setBusy(false);
    if (vErr) { setError('Incorrect or expired code — try the next one'); return; }
    onVerified();
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-card border border-border/50 rounded-2xl p-8 shadow-2xl">
        <div className="text-center mb-6">
          <BrandLogo className="mx-auto h-10 mb-4" />
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <ShieldCheck className="h-4 w-4" /> Two-factor verification
          </div>
        </div>
        {error && (
          <div className="mb-4 flex items-start gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-lg p-3">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" /><span>{error}</span>
          </div>
        )}
        <form onSubmit={submit} className="space-y-4">
          <input
            value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric" autoFocus placeholder="123456"
            className="w-full px-4 py-3 rounded-lg bg-muted border border-border/50 text-center text-lg tracking-[0.5em] font-mono min-h-[44px]"
          />
          <button type="submit" disabled={busy || code.length < 6}
            className="w-full py-3 rounded-lg bg-primary text-primary-foreground font-medium disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Verify
          </button>
        </form>
        <button onClick={() => supabase.auth.signOut()} className="mt-4 w-full py-2 text-xs text-muted-foreground hover:text-foreground flex items-center justify-center gap-1.5">
          <LogOut className="h-3.5 w-3.5" /> Sign in with a different account
        </button>
      </div>
    </div>
  );
}