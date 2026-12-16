import { useCallback, useEffect, useRef } from "react";
import { LogoutDialog } from "../logout-dialog";
import type { Logout } from "./logout-control";

interface BlockedPanelProps {
  /** On the page of attention, where "Ver Pendências" would go nowhere. */
  inAttentionPage?: boolean | undefined;
  logout: Logout;
}

/**
 * The dialog of the work this device would lose, in a box that takes the focus when it opens. The button that was
 * pressed goes disabled while the sign-out runs, so the focus waits on the box; the page that draws it with its own
 * message uses this directly.
 */
export function BlockedPanel({
  logout,
  inAttentionPage = false,
}: BlockedPanelProps) {
  const { blocked, busy, cancel, discard, showAttention, start } = logout;
  const boxRef = useRef<HTMLDivElement>(null);
  // the warning may open in a part of the page that scrolls: bring it to view, with focus
  useEffect(() => {
    if (blocked) {
      boxRef.current?.scrollIntoView({ block: "nearest" });
      boxRef.current?.focus();
    }
  }, [blocked]);
  const retryFromPanel = useCallback(() => {
    boxRef.current?.focus();
    start();
  }, [start]);
  const discardFromPanel = useCallback(() => {
    boxRef.current?.focus();
    discard();
  }, [discard]);
  if (!blocked) {
    return null;
  }
  return (
    <div className="focus-ring" ref={boxRef} tabIndex={-1}>
      <LogoutDialog
        blocked={blocked}
        busy={busy}
        errorMessage={null}
        onCancel={cancel}
        onDiscard={discardFromPanel}
        onRetry={retryFromPanel}
        onShowAttention={inAttentionPage ? undefined : showAttention}
      />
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
    const active = document.activeElement;
    if (message && (!active || active === document.body)) {
      signOutRef.current?.focus();
    }
  }, [message]);
  return { logout: { ...logout, cancel: keepSignedIn }, signOutRef };
}
