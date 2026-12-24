import { useRef, useState } from 'react';
import { z } from 'zod';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { signInWithGoogle, logOut } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, CheckCircle2, ShieldCheck, AlertCircle, X } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';

const formSchema = z.object({
  first_name: z.string().trim().min(1, 'First name is required').max(80),
  last_name: z.string().trim().min(1, 'Last name is required').max(80),
  designation: z.string().trim().min(1, 'Designation is required').max(120),
  address: z.string().trim().min(1, 'Address is required').max(500),
  pin_code: z.string().trim().min(3, 'Pin code is required').max(20),
  mobile: z.string().trim().min(6, 'Mobile is required').max(20),
  email: z.string().trim().email('Valid email required').max(255),
});

type Stage = 'form' | 'done';

export default function RequestAccess() {
  const [stage, setStage] = useState<Stage>('form');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [googleIdToken, setGoogleIdToken] = useState<string | null>(null);
  const [verifiedMethod, setVerifiedMethod] = useState<'google_verified' | 'email_form' | null>(null);
  const [honeypot, setHoneypot] = useState('');
  const formLoadedAtRef = useRef<number>(Date.now());

  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    designation: '',
    address: '',
    pin_code: '',
    mobile: '',
    email: '',
  });

  const update = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleVerifyWithGoogle = async () => {
    setError(null);
    setGoogleBusy(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const gEmail = cred.user.email ?? '';
      const displayName = (cred.user.displayName ?? '').trim();
      const nameParts = displayName.split(/\s+/).filter(Boolean);

      setGoogleIdToken(idToken);
      setForm((prev) => ({
        ...prev,
        email: gEmail || prev.email,
        first_name: prev.first_name || nameParts[0] || '',
        last_name: prev.last_name || nameParts.slice(1).join(' ') || '',
      }));
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        setError(err?.message || 'Google verification failed. You can still submit with your clinic or Outlook email.');
      }
    }
    setGoogleBusy(false);
  };

  const clearGoogleVerification = () => {
    setGoogleIdToken(null);
    void logOut();
  };

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = formSchema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please fix the highlighted fields');
      return;
    }

    setBusy(true);
    const { data, error: err } = await supabase.functions.invoke('access-request-submit', {
      body: {
        ...parsed.data,
        website_honeypot: honeypot,
        form_loaded_at: formLoadedAtRef.current,
        ...(googleIdToken ? { google_id_token: googleIdToken } : {}),
      },
    });
    setBusy(false);

    if (err || !data?.ok) {
      setError((err as any)?.message || data?.error || 'Something went wrong. Please try again.');
      return;
    }

    if (googleIdToken) {
      // Keep applicant signed out cleanly until an administrator grants their workspace access
      await logOut();
    }
    setVerifiedMethod(data.verification_method ?? 'email_form');
    setStage('done');
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-background via-background to-primary/10 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center space-y-3">
          <BrandLogo className="mx-auto h-14" />
          <p className="text-xs uppercase tracking-widest text-muted-foreground">by Dr. Kartik Dholakia</p>
        </div>

        <div className="squircle-xl border border-border/60 bg-card/85 backdrop-blur-xl p-6 shadow-2xl">
          {stage === 'form' && (
            <form onSubmit={submitForm} className="space-y-4 relative">
              <div className="space-y-1">
                <h1 className="text-xl font-semibold">Request Access</h1>
                <p className="text-sm text-muted-foreground">
                  Verify your Google account for instant identity confirmation, or submit your clinic, Outlook, or work email for administrator review.
                </p>
              </div>

              {/* Honeypot field — invisible to humans and screen readers, catches automated form bots */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden opacity-0 pointer-events-none">
                <input
                  id="website_honeypot"
                  name="website_honeypot"
                  type="text"
                  aria-hidden="true"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              {googleIdToken ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-sm">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">Google Verified</span>
                      <span className="text-muted-foreground text-xs block truncate">{form.email}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearGoogleVerification}
                    className="p-1 rounded hover:bg-muted text-muted-foreground"
                    title="Use a different email"
                    aria-label="Clear Google verification"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleVerifyWithGoogle}
                    disabled={googleBusy || busy}
                    className="w-full py-2.5 px-4 rounded-lg border border-border bg-background hover:bg-muted text-foreground font-medium text-sm flex items-center justify-center gap-2.5 min-h-[44px] disabled:opacity-50 transition-colors"
                  >
                    {googleBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <GoogleIcon />
                    )}
                    <span>Verify with Google (Recommended)</span>
                  </button>

                  <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                    <span className="flex-1 h-px bg-border" />
                    <span>OR USE OUTLOOK / CLINIC EMAIL</span>
                    <span className="flex-1 h-px bg-border" />
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="fn">First name</Label>
                  <Input id="fn" value={form.first_name} onChange={update('first_name')} required maxLength={80} />
                </div>
                <div>
                  <Label htmlFor="ln">Last name</Label>
                  <Input id="ln" value={form.last_name} onChange={update('last_name')} required maxLength={80} />
                </div>
              </div>

              <div>
                <Label htmlFor="dsg">Designation / Role</Label>
                <Input
                  id="dsg"
                  value={form.designation}
                  onChange={update('designation')}
                  placeholder="e.g. Orthodontist, Resident, Faculty"
                  required
                  maxLength={120}
                />
              </div>

              <div>
                <Label htmlFor="addr">Clinic / Institution Address</Label>
                <Textarea id="addr" value={form.address} onChange={update('address')} required maxLength={500} rows={2} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="pin">Pin / Postal code</Label>
                  <Input id="pin" value={form.pin_code} onChange={update('pin_code')} required maxLength={20} />
                </div>
                <div>
                  <Label htmlFor="mob">Mobile</Label>
                  <Input id="mob" value={form.mobile} onChange={update('mobile')} required maxLength={20} inputMode="tel" />
                </div>
              </div>

              <div>
                <Label htmlFor="em">Email</Label>
                <Input
                  id="em"
                  type="email"
                  value={form.email}
                  onChange={update('email')}
                  readOnly={Boolean(googleIdToken)}
                  required
                  maxLength={255}
                  placeholder="doctor@clinic.com or name@outlook.com"
                  className={googleIdToken ? 'bg-muted/60 cursor-not-allowed' : ''}
                />
              </div>

              {error && (
                <div
                  className="flex items-start gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-lg p-3"
                  role="alert"
                >
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <Button type="submit" className="w-full min-h-[44px]" disabled={busy}>
                {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Submit Access Request
              </Button>

              <p className="text-xs text-muted-foreground text-center">
                Already have an account or access code?{' '}
                <Link to="/" className="text-primary hover:underline font-medium">
                  Sign in
                </Link>
              </p>
            </form>
          )}

          {stage === 'done' && (
            <div className="text-center space-y-4 py-4">
              <CheckCircle2 className="w-14 h-14 text-emerald-500 mx-auto" />
              <div className="space-y-1">
                <h1 className="text-xl font-semibold">Request Submitted</h1>
                {verifiedMethod === 'google_verified' && (
                  <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Google identity verified for {form.email}
                  </p>
                )}
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Thank you, {form.first_name}. Your request is now in the administrator review queue. Once approved, your administrator will share your personal Access Code and assigned modules.
              </p>
              <Link
                to="/"
                className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
              >
                Back to sign-in
              </Link>
            </div>
          )}
        </div>

        <p className="text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} Kartik Dholakia
        </p>
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4" />
      <path d="M9 18c2.43 0 4.467-.806 5.956-2.185l-2.908-2.258c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" fill="#34A853" />
      <path d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332z" fill="#FBBC05" />
      <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.167 6.656 3.58 9 3.58z" fill="#EA4335" />
    </svg>
  );
}