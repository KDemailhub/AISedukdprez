/**
 * OnboardingGate — shown to authenticated users who don't yet have a
 * tenant or any role assigned. Prevents the confusing "blank app" state
 * where RLS hides everything and the user can't tell why.
 */
import { Link } from 'react-router-dom';
import { useLicense } from '@/contexts/LicenseContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { BrandLogo } from '@/components/BrandLogo';
import { UserPlus, LogOut, ShieldAlert, WifiOff } from 'lucide-react';

interface Props { children: React.ReactNode }

export function OnboardingGate({ children }: Props) {
  const { user, adminName, isSuperAdmin, hasRole, signOut, identityStatus } = useLicense();
  const online = useOnlineStatus();

  if (!user) return <>{children}</>;

  const anyRole = isSuperAdmin
    || hasRole('editor') || hasRole('media') || hasRole('uploader')
    || hasRole('presenter') || hasRole('podcast');

  if (anyRole && (adminName || isSuperAdmin)) return <>{children}</>;

  // Server unreachable and no cached identity on this device: this is a
  // connectivity problem, not a pending account. Never show "Account pending".
  if (identityStatus === 'error' || (!online && identityStatus !== 'loaded')) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4 sm:p-6">
        <div className="max-w-md w-full bg-card border border-border/50 squircle-xl p-6 sm:p-8 shadow-2xl text-center">
          <BrandLogo className="mx-auto h-9 mb-6" />
          <div className="mx-auto h-12 w-12 squircle bg-primary/10 flex items-center justify-center mb-4">
            <WifiOff className="h-6 w-6 text-primary" />
          </div>
          <h1 className="text-xl font-semibold mb-2">You're offline</h1>
          <p className="text-sm text-muted-foreground mb-6">
            We couldn't reach the server to confirm your access. Reconnect once and this device will remember your workspace and roles for offline use.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              onClick={() => window.location.reload()}
              className="flex-1 py-2.5 squircle tap-press bg-primary text-primary-foreground text-sm font-medium min-h-[44px]"
            >
              Try again
            </button>
            <button onClick={signOut} className="flex items-center justify-center gap-2 py-2.5 px-4 squircle tap-press bg-muted text-sm min-h-[44px]">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Still resolving identity — don't flash a misleading screen.
  if (identityStatus !== 'loaded') return <>{children}</>;

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4 sm:p-6">
      <div className="max-w-md w-full bg-card border border-border/50 squircle-xl p-6 sm:p-8 shadow-2xl text-center">
        <BrandLogo className="mx-auto h-9 mb-6" />
        <div className="mx-auto h-12 w-12 squircle bg-primary/10 flex items-center justify-center mb-4">
          <ShieldAlert className="h-6 w-6 text-primary" />
        </div>
        <h1 className="text-xl font-semibold mb-2">Account pending</h1>
        <p className="text-sm text-muted-foreground mb-6">
          You're signed in as <span className="font-medium text-foreground break-all">{user.email}</span>, but your account hasn't been assigned a workspace or role yet.
        </p>
        <div className="bg-muted/40 border border-border/40 squircle-sm p-3.5 text-left mb-6">
          <p className="text-xs text-muted-foreground mb-1.5 font-medium">Next step</p>
          <p className="text-sm leading-relaxed">
            Submit an access request with your details so an administrator can approve your workspace, modules, and access code.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <Link
            to="/request-access"
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 squircle tap-press bg-primary text-primary-foreground text-sm font-medium min-h-[44px] hover:opacity-90"
          >
            <UserPlus className="h-4 w-4" /> Submit access request
          </Link>
          <button onClick={signOut} className="flex items-center justify-center gap-2 py-2.5 px-4 squircle tap-press bg-muted text-sm min-h-[44px]">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
