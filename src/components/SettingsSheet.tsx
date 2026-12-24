/**
 * SettingsSheet — per-user self-service:
 *   • change display name
 *   • AI credit usage meter
 *   • Access & Security (sign-in method, expiry, and Master Access Code management for Super Admins)
 *   • appearance / theme
 *   • sign out
 */
import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AppInstallSection } from './offline/AppInstallSection';
import { useLicense } from '@/contexts/LicenseContext';
import { useAiCredits } from '@/hooks/useAiCredits';
import { useToastContext } from '@/hooks/useToast.tsx';
import { supabase } from '@/integrations/supabase/client';
import { useTheme, THEMES, DEFAULT_CUSTOM } from '@/contexts/ThemeContext';
import {
  Loader2,
  KeyRound,
  User as UserIcon,
  Sparkles,
  LogOut,
  Globe,
  Palette,
  Check,
  ShieldCheck,
  Eye,
  EyeOff,
  Wand2,
  Copy,
} from 'lucide-react';

interface Props { open: boolean; onOpenChange: (v: boolean) => void }

function generateReadableCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = (len: number) => {
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => alphabet[b % alphabet.length]).join('');
  };
  return `KD-${seg(4)}-${seg(4)}`;
}

export function SettingsSheet({ open, onOpenChange }: Props) {
  const { user, license, isSuperAdmin, accessExpiresAt, refresh, signOut } = useLicense();
  const { theme, setTheme, custom, setCustom } = useTheme();
  const { creditsLimit, creditsUsed: used, remaining } = useAiCredits();
  const { addToast } = useToastContext();

  const [displayName, setDisplayName] = useState('');
  const [savingName, setSavingName] = useState(false);

  // Super Admin Master Access Code controls
  const [newAccessCode, setNewAccessCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [savingCode, setSavingCode] = useState(false);
  const [lastSavedCode, setLastSavedCode] = useState<string | null>(null);

  const [signingOutAll, setSigningOutAll] = useState(false);

  useEffect(() => {
    if (open) {
      setDisplayName(license?.adminDisplayName ?? '');
      setNewAccessCode('');
      setShowCode(false);
      setLastSavedCode(null);
    }
  }, [open, license?.adminDisplayName]);

  const authProvider = (user as any)?.app_metadata?.provider === 'access_code'
    ? 'Access Code'
    : 'Google Account';

  const saveName = async () => {
    if (!user) return;
    setSavingName(true);
    const { error } = await supabase.from('profiles').update({ display_name: displayName.trim() || null }).eq('user_id', user.id);
    setSavingName(false);
    if (error) addToast(error.message, 'error');
    else { addToast('Display name updated', 'success'); refresh(); }
  };

  const updateMasterAccessCode = async () => {
    if (!user || !isSuperAdmin) return;
    const trimmed = newAccessCode.trim();
    if (trimmed.length < 4) {
      addToast('Access code must be at least 4 characters', 'error');
      return;
    }
    setSavingCode(true);
    try {
      const { data, error } = await supabase.functions.invoke('manage-users', {
        body: {
          action: 'set_access_code',
          userId: user.id,
          accessCode: trimmed,
        },
      });
      if (error || data?.error) {
        addToast(data?.error || error?.message || 'Could not update Access Code', 'error');
      } else {
        setLastSavedCode(trimmed);
        setNewAccessCode('');
        addToast('Master Access Code updated', 'success');
      }
    } catch (e: any) {
      addToast(e?.message || 'Could not update Access Code', 'error');
    }
    setSavingCode(false);
  };

  const copyLastSavedCode = async () => {
    if (!lastSavedCode) return;
    try {
      await navigator.clipboard.writeText(lastSavedCode);
      addToast('Access code copied', 'success');
    } catch {
      addToast('Unable to copy automatically', 'error');
    }
  };

  const signOutEverywhere = async () => {
    setSigningOutAll(true);
    try {
      await signOut();
      addToast('Signed out', 'success');
    } catch (e: any) {
      addToast(e?.message || 'Failed to sign out', 'error');
    }
    setSigningOutAll(false);
    onOpenChange(false);
  };

  const usagePct = creditsLimit ? Math.min(100, Math.round((used / creditsLimit) * 100)) : 0;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader><SheetTitle>Settings</SheetTitle></SheetHeader>

        <div className="mt-6 space-y-8 pb-6">
          {/* Profile */}
          <section>
            <div className="flex items-center gap-2 mb-3 text-sm font-medium text-muted-foreground"><UserIcon className="h-4 w-4" /> Profile</div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground">Email</label>
                <div className="text-sm font-medium break-all">{user?.email}</div>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Display name</label>
                <input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={80}
                  className="w-full mt-1 px-3 py-2 rounded-lg bg-muted border border-border/50 text-sm min-h-[44px]" />
              </div>
              <button onClick={saveName} disabled={savingName}
                className="w-full py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]">
                {savingName && <Loader2 className="h-4 w-4 animate-spin" />} Save name
              </button>
            </div>
          </section>

          <AppInstallSection />

          {/* AI usage */}
          <section>
            <div className="flex items-center gap-2 mb-3 text-sm font-medium text-muted-foreground"><Sparkles className="h-4 w-4" /> AI usage (this month)</div>
            {creditsLimit == null ? (
              <p className="text-sm text-muted-foreground">No monthly limit — AI features are unrestricted for your account.</p>
            ) : (
              <>
                <div className="flex items-baseline justify-between mb-2">
                  <span className="text-2xl font-bold">{used}<span className="text-sm font-normal text-muted-foreground"> / {creditsLimit}</span></span>
                  <span className="text-xs text-muted-foreground">{remaining} remaining</span>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div className="h-full bg-primary transition-all" style={{ width: `${usagePct}%` }} />
                </div>
                <p className="text-xs text-muted-foreground mt-2">Resets at the start of each calendar month.</p>
              </>
            )}
          </section>

          {/* Access & Security */}
          <section>
            <div className="flex items-center gap-2 mb-3 text-sm font-medium text-muted-foreground">
              <ShieldCheck className="h-4 w-4" /> Access &amp; security
            </div>
            <div className="rounded-lg border border-border/50 bg-muted/40 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Sign-in method</span>
                <span className="font-medium text-foreground">{authProvider}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Workspace access</span>
                <span className="font-medium text-foreground">
                  {accessExpiresAt ? `Valid until ${new Date(accessExpiresAt).toLocaleDateString()}` : 'Unlimited'}
                </span>
              </div>
            </div>

            {isSuperAdmin ? (
              <div className="mt-3 space-y-3 rounded-lg border border-border/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-primary" /> Master Access Code
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNewAccessCode(generateReadableCode());
                      setShowCode(true);
                    }}
                    className="text-xs text-primary hover:underline inline-flex items-center gap-1 min-h-[32px]"
                  >
                    <Wand2 className="h-3 w-3" /> Generate
                  </button>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Used to unlock your Master Admin session after Google Sign-In and to confirm permanent deletions.
                </p>
                <div className="relative">
                  <input
                    type={showCode ? 'text' : 'password'}
                    name="inkd-settings-master-code"
                    autoComplete="one-time-code"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    spellCheck={false}
                    value={newAccessCode}
                    onChange={e => setNewAccessCode(e.target.value)}
                    placeholder="Enter new Master Access Code"
                    className="w-full pl-3 pr-11 py-2 rounded-lg bg-muted border border-border/50 text-sm min-h-[44px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCode(v => !v)}
                    aria-label={showCode ? 'Hide code' : 'Show code'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-muted-foreground hover:text-foreground min-h-[40px] min-w-[40px] flex items-center justify-center"
                  >
                    {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={updateMasterAccessCode}
                  disabled={savingCode || newAccessCode.trim().length < 4}
                  className="w-full py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]"
                >
                  {savingCode && <Loader2 className="h-4 w-4 animate-spin" />} Update Master Access Code
                </button>
                {lastSavedCode && (
                  <div className="flex items-center justify-between gap-2 rounded-md bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs">
                    <span className="text-emerald-700 dark:text-emerald-300 font-mono truncate">{lastSavedCode}</span>
                    <button
                      type="button"
                      onClick={copyLastSavedCode}
                      className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-medium shrink-0"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground mt-2.5 leading-relaxed">
                Your access is managed via Google Sign-In or an administrator-issued Access Code. Contact your administrator if you need your code rotated or extended.
              </p>
            )}
          </section>

          {/* Appearance */}
          <section>
            <div className="flex items-center gap-2 mb-3 text-sm font-medium text-muted-foreground"><Palette className="h-4 w-4" /> Appearance</div>
            <div className="grid grid-cols-1 gap-2">
              {THEMES.map(t => (
                <button key={t.id} onClick={() => setTheme(t.id)}
                  className={`flex items-center gap-3 p-3 rounded-lg border text-left transition-colors min-h-[44px] ${theme === t.id ? 'border-primary bg-primary/10' : 'border-border/50 hover:bg-muted'}`}>
                  <span className="flex shrink-0 overflow-hidden rounded-md border border-border/50">
                    {t.id === 'custom'
                      ? [36, 46, 56, 66].map(l => (
                          <span key={l} className="h-8 w-4" style={{ background: `hsl(${custom.hue} ${custom.saturation}% ${l}%)` }} />
                        ))
                      : t.swatch.map(c => <span key={c} className="h-8 w-4" style={{ background: c }} />)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t.label}</span>
                    <span className="block text-xs text-muted-foreground truncate">{t.description}</span>
                  </span>
                  {theme === t.id && <Check className="h-4 w-4 text-primary shrink-0" />}
                </button>
              ))}
            </div>

            {theme === 'custom' && (
              <div className="mt-3 space-y-3 rounded-lg border border-border/50 p-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Base</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['light', 'dark'] as const).map(b => (
                      <button key={b} onClick={() => setCustom({ ...custom, base: b })}
                        className={`rounded-md border px-3 py-2 text-xs capitalize transition-colors min-h-[40px] ${custom.base === b ? 'border-primary bg-primary/10' : 'border-border/50 hover:bg-muted'}`}>
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Brand colour</label>
                  <input type="range" min={0} max={360} value={custom.hue}
                    onChange={e => setCustom({ ...custom, hue: Number(e.target.value) })}
                    className="w-full accent-[hsl(var(--primary))]"
                    style={{ background: 'linear-gradient(90deg, hsl(0 80% 50%), hsl(60 80% 50%), hsl(120 80% 50%), hsl(180 80% 50%), hsl(240 80% 50%), hsl(300 80% 50%), hsl(360 80% 50%))', borderRadius: 999, height: 8 }} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Intensity</label>
                  <input type="range" min={10} max={100} value={custom.saturation}
                    onChange={e => setCustom({ ...custom, saturation: Number(e.target.value) })}
                    className="w-full accent-[hsl(var(--primary))]" />
                </div>
                <button onClick={() => setCustom(DEFAULT_CUSTOM)}
                  className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2">
                  Reset custom colours
                </button>
              </div>
            )}
          </section>

          {/* Session */}
          <section>
            <div className="flex items-center gap-2 mb-3 text-sm font-medium text-muted-foreground"><Globe className="h-4 w-4" /> Session</div>
            <button onClick={signOutEverywhere} disabled={signingOutAll}
              className="w-full py-2.5 rounded-lg bg-destructive/10 text-destructive border border-destructive/30 text-sm font-medium hover:bg-destructive/15 disabled:opacity-50 flex items-center justify-center gap-2 min-h-[44px]">
              {signingOutAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />} Sign out
            </button>
            <p className="text-xs text-muted-foreground mt-2">Ends your current session on this device.</p>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
