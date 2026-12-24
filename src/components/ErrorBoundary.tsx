/**
 * ErrorBoundary — catches uncaught render errors anywhere in the tree
 * and presents a recoverable screen instead of a blank page.
 */
import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw, LogOut } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

interface Props { children: ReactNode }
interface State { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error('[ErrorBoundary]', error, info);
    // Best-effort persist for super-admin diagnostics. Never throw.
    (async () => {
      try {
        const { data } = await supabase.auth.getUser();
        await supabase.from('client_errors').insert({
          user_id: data?.user?.id ?? null,
          user_email: data?.user?.email ?? null,
          message: error.message?.slice(0, 1000) ?? 'unknown',
          stack: (error.stack ?? '').slice(0, 4000),
          url: typeof window !== 'undefined' ? window.location.href : null,
          user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
        });
      } catch { /* noop */ }
    })();
  }

  reset = () => this.setState({ error: null });

  signOut = async () => {
    try { await supabase.auth.signOut(); } catch { /* noop */ }
    window.location.href = '/';
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="max-w-md w-full bg-card border border-border/50 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center gap-3 mb-3">
            <AlertTriangle className="h-6 w-6 text-destructive" />
            <h2 className="text-lg font-semibold">Something went wrong</h2>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            An unexpected error occurred. You can try again, or sign out and back in if it keeps happening.
          </p>
          <pre className="text-xs bg-muted/50 border border-border/30 rounded-lg p-3 max-h-32 overflow-auto mb-4 whitespace-pre-wrap break-words">
            {this.state.error.message}
          </pre>
          <div className="flex gap-2">
            <button onClick={this.reset} className="flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-primary text-primary-foreground text-sm font-medium min-h-[44px]">
              <RotateCcw className="h-4 w-4" /> Try again
            </button>
            <button onClick={this.signOut} className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-muted text-sm min-h-[44px]">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }
}
