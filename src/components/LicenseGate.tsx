/**
 * LicenseGate — unified Google Sign-In + Two-Step Email & Access Code auth screen.
 *
 * Supports:
 * 1. Continue with Google (with automatic 2nd-factor Master Access Code unlock for super-admins who have one configured)
 * 2. Two-Step Email → Access Code sign-in (email first, then access code box with autofill suppression)
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLicense } from '@/contexts/LicenseContext';
import { lovable } from '@/integrations/lovable';
import { authFetch, signInWithAccessCode } from '@/lib/firebase';
import { BrandLogo } from '@/components/BrandLogo';
import {
  Loader2,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  LogOut,
} from 'lucide-react';

interface Props {
  children: React.ReactNode;
}

const MASTER_UNLOCK_PREFIX = 'inkd_master_unlocked:';

export function LicenseGate({ children }: Props) {
  const { isLicenseValid, user, signOut } = useLicense();

  // Two-step Email -> Access Code state
  const [codeStep, setCodeStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [showCode, setShowCode] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Master Admin 2nd-factor Access Code gate after Google Sign-In
  const [masterCodeRequired, setMasterCodeRequired] = useState(false);
  const [masterCheckDone, setMasterCheckDone] = useState(false);
  const [masterCodeInput, setMasterCodeInput] = useState('');
  const [masterShowCode, setMasterShowCode] = useState(false);
  const [masterBusy, setMasterBusy] = useState(false);
  const [masterError, setMasterError] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setMasterCodeRequired(false);
      setMasterCheckDone(false);
      setMasterCodeInput('');
      setMasterError('');
      return;
    }

    (async () => {
      // If signed in via Access Code already, no extra Master Access Code prompt needed
      const provider = (user as any)?.app_metadata?.provider;
      if (provider === 'access_code') {
        if (!cancelled) {
          setMasterCodeRequired(false);
          setMasterCheckDone(true);
        }
        return;
      }

      const alreadyUnlocked =
        typeof window !== 'undefined' &&
        window.sessionStorage.getItem(`${MASTER_UNLOCK_PREFIX}${user.id}`) === '1';
      if (alreadyUnlocked) {
        if (!cancelled) {
          setMasterCodeRequired(false);
          setMasterCheckDone(true);
        }
        return;
      }

      try {
        const resp = await authFetch('/api/auth/me');
        if (resp.ok) {
          const me = await resp.json();
          if (!cancelled) {
            setMasterCodeRequired(Boolean(me?.isSuperAdmin && me?.hasAccessCode));
          }
        }
      } catch {
        /* fail open if offline */
      }
      if (!cancelled) setMasterCheckDone(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  const submitMasterUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !masterCodeInput.trim()) return;
    setMasterError('');
    setMasterBusy(true);
    try {
      const resp = await authFetch('/api/auth/verify-master-code', {
        method: 'POST',
        body: JSON.stringify({ accessCode: masterCodeInput.trim(), mode: 'master_unlock' }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json.ok) {
        setMasterError(json?.error || 'Incorrect Master Access Code.');
        setMasterBusy(false);
        return;
      }
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(`${MASTER_UNLOCK_PREFIX}${user.id}`, '1');
      }
      setMasterCodeInput('');
      setMasterCodeRequired(false);
    } catch (err: any) {
      setMasterError(err?.message || 'Verification failed. Please try again.');
    }
    setMasterBusy(false);
  };

  if (user && masterCheckDone && masterCodeRequired) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-card border border-border/50 squircle-xl p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="mx-auto h-12 w-12 squircle bg-primary/15 text-primary flex items-center justify-center">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-semibold">Master Admin Verification</h1>
            <p className="text-sm text-muted-foreground">
              Signed in as <span className="font-medium text-foreground break-all">{user.email}</span>. Enter your Master Access Code to unlock this session.
            </p>
          </div>

          {masterError && (
            <div
              className="flex items-start gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-lg p-3"
              role="alert"
            >
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{masterError}</span>
            </div>
          )}

          <form onSubmit={submitMasterUnlock} className="space-y-4" autoComplete="off">
            <div className="relative">
              <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                type={masterShowCode ? 'text' : 'password'}
                name="inkd-master-code"
                autoComplete="one-time-code"
                data-lpignore="true"
                data-1p-ignore="true"
                spellCheck={false}
                autoFocus
                required
                value={masterCodeInput}
                onChange={(e) => setMasterCodeInput(e.target.value)}
                placeholder="Master Access Code"
                aria-label="Master Access Code"
                className="w-full pl-10 pr-12 py-3 rounded-lg bg-muted border border-border/50 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 min-h-[44px]"
              />
              <button
                type="button"
                onClick={() => setMasterShowCode((s) => !s)}
                aria-label={masterShowCode ? 'Hide access code' : 'Show access code'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 hover:bg-muted-foreground/20 rounded min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                {masterShowCode ? (
                  <EyeOff className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <Eye className="h-4 w-4 text-muted-foreground" />
                )}
              </button>
            </div>
            <button
              type="submit"
              disabled={masterBusy || !masterCodeInput.trim()}
              className="w-full py-3 rounded-lg bg-primary text-primary-foreground hover:opacity-90 font-medium disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]"
            >
              {masterBusy && <Loader2 className="h-4 w-4 animate-spin" />}
              Unlock Workspace
            </button>
          </form>

          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full text-xs text-muted-foreground hover:text-foreground inline-flex items-center justify-center gap-1.5 py-2 min-h-[40px]"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out and use another account
          </button>
        </div>
      </div>
    );
  }

  if (isLicenseValid && user && !masterCheckDone) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isLicenseValid && user) return <>{children}</>;

  const redirectUrl = `${window.location.origin}/`;

  const submitEmailStep = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }
    setEmail(trimmed);
    setAccessCode('');
    setCodeStep('code');
  };

  const submitAccessCodeSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!accessCode.trim()) {
      setError('Please enter your access code.');
      return;
    }
    setLoading(true);
    const res = await signInWithAccessCode(email.trim(), accessCode.trim());
    if (res.error) {
      setError(res.error);
    }
    setLoading(false);
  };

  const signInGoogle = async () => {
    setError('');
    setLoading(true);
    const result = await lovable.auth.signInWithOAuth('google', { redirect_uri: redirectUrl });
    if (result?.error) setError(result.error.message || 'Google sign-in failed');
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-card border border-border/50 squircle-xl p-6 sm:p-8 shadow-2xl">
        <div className="text-center mb-7">
          <BrandLogo className="mx-auto h-11 sm:h-12" />
          <p className="text-sm text-muted-foreground mt-1.5">Sign in to continue</p>
        </div>

        {error && (
          <div
            className="mb-4 flex items-start gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/30 squircle-sm p-3"
            role="alert"
          >
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="button"
          onClick={signInGoogle}
          disabled={loading}
          aria-label="Continue with Google"
          className="w-full py-3 squircle tap-press bg-primary text-primary-foreground hover:opacity-90 font-medium flex items-center justify-center gap-2.5 min-h-[44px] disabled:opacity-50 shadow-sm"
        >
          <span className="bg-white rounded-full p-1 flex items-center justify-center" aria-hidden="true">
            <GoogleIcon />
          </span>
          <span>Continue with Google</span>
        </button>

        <div className="my-5 flex items-center gap-3 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
          <span className="flex-1 h-px bg-border" />
          <span>Or sign in with access code</span>
          <span className="flex-1 h-px bg-border" />
        </div>

        {codeStep === 'email' ? (
          <form onSubmit={submitEmailStep} className="space-y-4">
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="you@example.com"
                aria-label="Email address"
                autoComplete="email"
                maxLength={120}
                className="w-full pl-10 pr-4 py-3 squircle-sm bg-muted border border-border/50 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 min-h-[44px]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 squircle tap-press border border-border bg-background hover:bg-muted text-foreground font-medium disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]"
            >
              <span>Continue</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <p className="text-xs text-muted-foreground text-center leading-relaxed">
              Enter your registered email first, then enter the access code issued by your administrator.
            </p>
          </form>
        ) : (
          <form onSubmit={submitAccessCodeSignIn} className="space-y-4" autoComplete="off">
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-muted/60 border border-border/50 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span className="font-medium truncate">{email}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCodeStep('email');
                  setAccessCode('');
                  setError('');
                }}
                className="text-primary hover:underline inline-flex items-center gap-1 shrink-0 font-medium py-1"
              >
                <ArrowLeft className="h-3 w-3" /> Change
              </button>
            </div>

            <div className="relative">
              <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                type={showCode ? 'text' : 'password'}
                name="inkd-access-code"
                autoComplete="one-time-code"
                data-lpignore="true"
                data-1p-ignore="true"
                spellCheck={false}
                autoFocus
                required
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder="Enter access code"
                aria-label="Access code"
                maxLength={128}
                className="w-full pl-10 pr-12 py-3 squircle-sm bg-muted border border-border/50 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 min-h-[44px]"
              />
              <button
                type="button"
                onClick={() => setShowCode((s) => !s)}
                aria-label={showCode ? 'Hide access code' : 'Show access code'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 hover:bg-muted-foreground/20 rounded min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                {showCode ? (
                  <EyeOff className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <Eye className="h-4 w-4 text-muted-foreground" />
                )}
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 squircle tap-press border border-border bg-background hover:bg-muted text-foreground font-medium disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Sign in with Access Code
            </button>
            <p className="text-xs text-muted-foreground text-center leading-relaxed">
              Forgot or need a new code? Ask your administrator to rotate your access code.
            </p>
          </form>
        )}

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Need workspace access?{' '}
          <Link to="/request-access" className="text-primary hover:underline font-medium">
            Request access
          </Link>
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

// Preferred name going forward.
export { LicenseGate as AuthGate };
