/**
 * OAuth 2.1 consent screen for MCP clients (ChatGPT, Claude, Cursor, Lovable…).
 * Mounted at /.lovable/oauth/consent behind the normal sign-in gate.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { BrandLogo } from '@/components/BrandLogo';
import { Loader2, ShieldCheck, AlertCircle } from 'lucide-react';

type AuthorizationDetails = {
  client?: { name?: string; client_name?: string; client_uri?: string };
  redirect_url?: string;
  redirect_to?: string;
};

type OAuthApi = {
  getAuthorizationDetails: (id: string) => Promise<{ data: AuthorizationDetails | null; error: { message: string } | null }>;
  approveAuthorization: (id: string) => Promise<{ data: AuthorizationDetails | null; error: { message: string } | null }>;
  denyAuthorization: (id: string) => Promise<{ data: AuthorizationDetails | null; error: { message: string } | null }>;
};

const oauthApi = () => (supabase.auth as unknown as { oauth: OAuthApi }).oauth;

export default function OAuthConsent() {
  const [params] = useSearchParams();
  const authorizationId = params.get('authorization_id') ?? '';
  const [details, setDetails] = useState<AuthorizationDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!authorizationId) { setError('Missing authorization_id in the request URL.'); return; }
      try {
        const { data, error } = await oauthApi().getAuthorizationDetails(authorizationId);
        if (!active) return;
        if (error) { setError(error.message); return; }
        const immediate = data?.redirect_url ?? data?.redirect_to;
        if (immediate && !data?.client) { window.location.href = immediate; return; }
        setDetails(data);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Could not load this request.');
      }
    })();
    return () => { active = false; };
  }, [authorizationId]);

  const decide = async (approve: boolean) => {
    setBusy(true); setError(null);
    try {
      const api = oauthApi();
      const { data, error } = approve
        ? await api.approveAuthorization(authorizationId)
        : await api.denyAuthorization(authorizationId);
      if (error) { setBusy(false); setError(error.message); return; }
      const target = data?.redirect_url ?? data?.redirect_to;
      if (!target) { setBusy(false); setError('No redirect returned by the authorization server.'); return; }
      window.location.href = target;
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : 'Could not complete the request.');
    }
  };

  const clientName = details?.client?.name ?? details?.client?.client_name ?? 'this application';

  return (
    <main className="min-h-[100dvh] flex items-center justify-center p-6 bg-background">
      <div className="w-full max-w-md glass-panel-elevated rounded-2xl border border-border/60 p-6 space-y-5">
        <div className="flex items-center gap-3">
          <BrandLogo className="h-8" />
        </div>

        {error ? (
          <div className="space-y-3">
            <div className="flex items-start gap-2 text-destructive text-sm">
              <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <p>{error}</p>
            </div>
            <p className="text-xs text-muted-foreground">
              The request may have expired. Start the connection again from the client app.
            </p>
          </div>
        ) : !details ? (
          <div className="flex items-center gap-2 text-muted-foreground text-sm py-6">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading authorization request…
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-primary">
                <ShieldCheck className="h-5 w-5" />
                <h1 className="text-lg font-semibold">Connect {clientName}</h1>
              </div>
              <p className="text-sm text-muted-foreground">
                {clientName} is asking to access your courses, topics and media library through this
                app&apos;s agent tools. It will act as you and can only see what your account can see.
              </p>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => decide(true)}
                className="flex-1 py-2.5 rounded-lg bg-primary text-primary-foreground font-medium hover:bg-primary/90 disabled:opacity-50 min-h-[44px]"
              >
                {busy ? 'Working…' : 'Approve'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => decide(false)}
                className="flex-1 py-2.5 rounded-lg border border-border bg-background hover:bg-muted font-medium disabled:opacity-50 min-h-[44px]"
              >
                Deny
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
