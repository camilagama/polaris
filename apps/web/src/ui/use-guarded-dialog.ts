import { useCallback } from "react";

interface GuardedDialogOptions {
  /** While true the dialog refuses to close: a request in flight must not lose its form. */
  busy: boolean;
  /** Runs once the close transition has finished, not when it starts. */
  onClosed: () => void;
  onDismiss: () => void;
}

interface GuardedDialogHandlers {
  onOpenChange: (next: boolean) => void;
  onOpenChangeComplete: (next: boolean) => void;
}

export function useGuardedDialog({
  busy,
  onClosed,
  onDismiss,
}: GuardedDialogOptions): GuardedDialogHandlers {
  const onOpenChange = useCallback(
    (next: boolean) => {
      if (!(next || busy)) {
        onDismiss();
      }
    },
    [busy, onDismiss]
  );
  const onOpenChangeComplete = useCallback(
    (next: boolean) => {
      if (!next) {
        onClosed();
      }
    },
    [onClosed]
  );
  return { onOpenChange, onOpenChangeComplete };
}
