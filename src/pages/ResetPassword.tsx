/**
 * /reset-password — legacy route redirect/guidance page.
 * inKD now authenticates exclusively via Google Sign-In or Administrator-issued Access Codes.
 */
import { Link } from 'react-router-dom';
import { BrandLogo } from '@/components/BrandLogo';
import { KeyRound, ArrowLeft } from 'lucide-react';

export default function ResetPassword() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-card border border-border/50 squircle-xl p-6 sm:p-8 shadow-2xl text-center space-y-5">
        <BrandLogo className="mx-auto h-11" />
        <div className="mx-auto h-12 w-12 squircle bg-primary/10 text-primary flex items-center justify-center">
          <KeyRound className="h-6 w-6" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">Password resets are no longer needed</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            inKD uses <span className="font-medium text-foreground">Google Sign-In</span> or an{' '}
            <span className="font-medium text-foreground">Administrator-issued Access Code</span>.
            If you misplaced your access code, ask your administrator to issue a fresh one.
          </p>
        </div>

        <div className="space-y-2.5 pt-2">
          <Link
            to="/"
            className="w-full py-3 squircle tap-press bg-primary text-primary-foreground hover:opacity-90 font-medium flex items-center justify-center gap-2 min-h-[44px]"
          >
            <ArrowLeft className="h-4 w-4" />
            Return to Sign In
          </Link>
          <Link
            to="/request-access"
            className="w-full py-3 squircle tap-press border border-border bg-background hover:bg-muted text-foreground text-sm font-medium flex items-center justify-center min-h-[44px]"
          >
            Request Workspace Access
          </Link>
        </div>
      </div>
    </div>
  );
}
