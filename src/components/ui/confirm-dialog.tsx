import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  variant?: 'default' | 'destructive';
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title = 'Kartik Dholakia',
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  variant = 'default',
}: ConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className={variant === 'destructive' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : ''}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ─── Access Code / Destructive Confirmation Dialog ─────────────────
interface PasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: (password: string) => void;
  variant?: 'default' | 'destructive';
}

export function PasswordDialog({
  open,
  onOpenChange,
  title = 'Confirm Action',
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  variant = 'default',
}: PasswordDialogProps) {
  const [password, setPassword] = useState('');
  const [showInput, setShowInput] = useState(false);

  const handleConfirm = () => {
    if (!password.trim()) return;
    onConfirm(password);
    setPassword('');
    setShowInput(false);
  };

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      setPassword('');
      setShowInput(false);
    }
    onOpenChange(isOpen);
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="py-2 relative">
          <Input
            type={showInput ? 'text' : 'password'}
            name="inkd-confirm-code"
            autoComplete="one-time-code"
            data-lpignore="true"
            data-1p-ignore="true"
            spellCheck={false}
            placeholder="Enter Access Code (or type DELETE)"
            aria-label="Access Code or DELETE confirmation"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleConfirm(); }}
            className="pr-16 min-h-[44px]"
            autoFocus
          />
          <button
            type="button"
            onClick={() => setShowInput((v) => !v)}
            className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 text-xs text-muted-foreground hover:text-foreground rounded min-h-[36px]"
          >
            {showInput ? 'Hide' : 'Show'}
          </button>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-[44px]">{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={!password.trim()}
            className={`min-h-[44px] ${variant === 'destructive' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : ''}`}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ─── Hooks ─────────────────────────────────────────────────────────
import { useState, useCallback, useRef } from 'react';

interface UseConfirmOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'destructive';
}

export function useConfirm() {
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [options, setOptions] = useState<UseConfirmOptions>({});
  const resolveRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback((desc: string, opts?: UseConfirmOptions): Promise<boolean> => {
    setDescription(desc);
    setOptions(opts || {});
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
    });
  }, []);

  const handleConfirm = useCallback(() => {
    resolveRef.current?.(true);
    resolveRef.current = null;
    setOpen(false);
  }, []);

  const handleOpenChange = useCallback((isOpen: boolean) => {
    if (!isOpen) {
      resolveRef.current?.(false);
      resolveRef.current = null;
    }
    setOpen(isOpen);
  }, []);

  const dialogProps = {
    open,
    onOpenChange: handleOpenChange,
    description,
    onConfirm: handleConfirm,
    title: options.title || 'Kartik Dholakia',
    confirmLabel: options.confirmLabel || 'Confirm',
    cancelLabel: options.cancelLabel || 'Cancel',
    variant: options.variant || ('default' as const),
  };

  return [dialogProps, confirm] as const;
}

export function usePasswordPrompt() {
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [options, setOptions] = useState<UseConfirmOptions>({});
  const resolveRef = useRef<((value: string | null) => void) | null>(null);

  const promptPassword = useCallback((desc: string, opts?: UseConfirmOptions): Promise<string | null> => {
    setDescription(desc);
    setOptions(opts || {});
    setOpen(true);
    return new Promise<string | null>((resolve) => {
      resolveRef.current = resolve;
    });
  }, []);

  const handleConfirm = useCallback((password: string) => {
    resolveRef.current?.(password);
    resolveRef.current = null;
    setOpen(false);
  }, []);

  const handleOpenChange = useCallback((isOpen: boolean) => {
    if (!isOpen) {
      resolveRef.current?.(null);
      resolveRef.current = null;
    }
    setOpen(isOpen);
  }, []);

  const dialogProps = {
    open,
    onOpenChange: handleOpenChange,
    description,
    onConfirm: handleConfirm,
    title: options.title || 'Kartik Dholakia',
    confirmLabel: options.confirmLabel || 'Confirm',
    cancelLabel: options.cancelLabel || 'Cancel',
    variant: options.variant || ('default' as const),
  };

  return [dialogProps, promptPassword] as const;
}
