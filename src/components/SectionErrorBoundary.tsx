/**
 * SectionErrorBoundary — scoped error boundary for a single view/section.
 * Keeps the rest of the app interactive (header, nav, other views) even if
 * one feature module crashes. Falls back to a compact inline panel with retry.
 *
 * Use alongside the global ErrorBoundary in App.tsx — that one stays as the
 * outermost safety net; this one isolates per-view failures.
 */
import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

interface Props {
  /** Friendly name of the section shown to the user, e.g. "Podcast". */
  name: string;
  children: ReactNode;
}
interface State { error: Error | null }

export class SectionErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error(`[SectionErrorBoundary:${this.props.name}]`, error, info);
    (async () => {
      try {
        const { data } = await supabase.auth.getUser();
        await supabase.from('client_errors').insert({
          user_id: data?.user?.id ?? null,
          user_email: data?.user?.email ?? null,
          message: `[${this.props.name}] ${error.message ?? 'unknown'}`.slice(0, 1000),
          stack: (error.stack ?? '').slice(0, 4000),
          url: typeof window !== 'undefined' ? window.location.href : null,
          user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
        });
      } catch { /* noop */ }
    })();
  }

  reset = () => {
    const msg = this.state.error?.message || '';
    const isChunkErr = /dynamically imported module|Failed to fetch|Importing a module script failed|ChunkLoadError/i.test(msg);
    if (isChunkErr && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="h-full w-full flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-card border border-border/50 rounded-2xl p-6 shadow-lg">
          <div className="flex items-center gap-3 mb-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            <h2 className="text-base font-semibold">
              {this.props.name} couldn't load
            </h2>
          </div>
          <p className="text-sm text-muted-foreground mb-3">
            Something went wrong in this section. The rest of the app is still working —
            you can switch views or try reloading this one.
          </p>
          <pre className="text-xs bg-muted/50 border border-border/30 rounded-lg p-2 max-h-24 overflow-auto mb-3 whitespace-pre-wrap break-words">
            {this.state.error.message}
          </pre>
          <button
            onClick={this.reset}
            className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-primary text-primary-foreground text-sm font-medium min-h-[40px]"
          >
            <RotateCcw className="h-4 w-4" /> Try again
          </button>
        </div>
      </div>
    );
  }
}
