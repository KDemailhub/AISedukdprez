import { useToastContext } from '@/hooks/useToast.tsx';
import { CheckCircle, XCircle, Info, X, Undo2 } from 'lucide-react';

export function ToastContainer() {
  const { toasts, removeToast } = useToastContext();

  const icons = {
    success: <CheckCircle className="h-5 w-5 text-success shrink-0" />,
    error: <XCircle className="h-5 w-5 text-destructive shrink-0" />,
    info: <Info className="h-5 w-5 text-primary shrink-0" />,
  };

  return (
    <div
      className="fixed bottom-4 left-3 right-3 sm:left-auto sm:right-4 z-50 flex flex-col items-stretch sm:items-end gap-2 pointer-events-none"
      role="region"
      aria-label="Notifications"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="toast-notification relative overflow-hidden animate-slide-up pointer-events-auto max-w-full sm:max-w-[420px] shadow-[var(--shadow-elevated)]"
        >
          {icons[toast.type]}
          <span className="text-sm font-medium flex-1 min-w-0 break-words">{toast.message}</span>
          {toast.onAction && toast.actionLabel && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onAction;
                removeToast(toast.id);
                if (fn) void fn();
              }}
              className="tap-cushion tap-press shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 squircle-sm bg-primary/15 text-primary hover:bg-primary/25 text-xs font-semibold transition-colors"
            >
              <Undo2 className="h-3.5 w-3.5" />
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => removeToast(toast.id)}
            className="tap-cushion ml-1 p-1.5 hover:bg-muted squircle-sm transition-colors shrink-0"
          >
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
          {toast.onAction && (
            <span
              aria-hidden="true"
              className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-primary/70 origin-left"
              style={{
                animation: `inkd-undo-countdown ${toast.durationMs}ms linear forwards`,
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}
