import { type FocusEvent, useCallback, useEffect, useRef } from "react";
import { focusIsLost } from "../../lib/focus";
import { LogoutDialog, UnansweredSaleDialog } from "../logout-dialog";
import type { Logout } from "./logout-control";

interface BlockedPanelProps {
  /** On the page of attention, where "Ver Pendências" would go nowhere. */
  inAttentionPage?: boolean | undefined;
  logout: Logout;
}

/**
 * The dialog of what leaving would lose (work not sent, or a sale with no answer), one at a time, in a box that
 * takes the focus when it opens. The button that was pressed goes disabled while the sign-out runs, so the focus waits
 * on the box; the page that draws it with its own message uses this directly.
 */
export function BlockedPanel({
  logout,
  inAttentionPage = false,
}: BlockedPanelProps) {
  const { blocked, busy, cancel, discard, rows, showAttention, start } = logout;
  const boxRef = useRef<HTMLDivElement>(null);
  // the warning may open in a part of the page that scrolls: bring it to view, with focus
  useEffect(() => {
    if (blocked) {
      boxRef.current?.scrollIntoView({ block: "nearest" });
      boxRef.current?.focus();
    }
  }, [blocked]);
  const heldRef = useRef<Element | null>(null);
  const hold = useCallback((event: FocusEvent) => {
    heldRef.current = event.target;
  }, []);
  // a row named again with the panel open may take away the button that had the focus
  useEffect(() => {
    if (heldRef.current && !heldRef.current.isConnected && focusIsLost()) {
      boxRef.current?.focus();
    }
  });
  const retryFromPanel = useCallback(() => {
    boxRef.current?.focus();
    start();
  }, [start]);
  const discardFromPanel = useCallback(() => {
    boxRef.current?.focus();
    discard();
  }, [discard]);
  const leaveFromPanel = useCallback(() => {
    if (blocked && !Array.isArray(blocked)) {
      boxRef.current?.focus();
      blocked.leaveAnyway();
    }
  }, [blocked]);
  if (!blocked) {
    return null;
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: not a control, it only hears which of its own took the focus
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: see above
    <div className="focus-ring" onFocus={hold} ref={boxRef} tabIndex={-1}>
      {Array.isArray(blocked) ? (
        <LogoutDialog
          blocked={rows ?? blocked}
          busy={busy}
          errorMessage={null}
          onCancel={cancel}
          onDiscard={discardFromPanel}
          onRetry={retryFromPanel}
          onShowAttention={inAttentionPage ? undefined : showAttention}
        />
      ) : (
        <UnansweredSaleDialog
          busy={busy}
          onCancel={cancel}
          onLeave={leaveFromPanel}
        />
      )}
    </div>
  );
}

/**
 * "Ficar conectado" closes the panel where the button that asked to sign out stands: the focus goes back to it. So does
 * a failure that took the panel away while the focus was inside it and left it on the page body.
 */
export function useKeepFocusOnSignOut(logout: Logout) {
  const signOutRef = useRef<HTMLButtonElement>(null);
  const { cancel, message } = logout;
  const keepSignedIn = useCallback(() => {
    cancel();
    signOutRef.current?.focus();
  }, [cancel]);
  useEffect(() => {
    if (message && focusIsLost()) {
      signOutRef.current?.focus();
    }
  }, [message]);
  return { logout: { ...logout, cancel: keepSignedIn }, signOutRef };
}
