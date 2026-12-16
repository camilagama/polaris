import LogOutIcon from "lucide-react/dist/esm/icons/log-out";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/ui/button";
import { ResultAlert } from "@/ui/result-notice";
import { useSignedInEmail } from "../../app-shell/signed-in-email";
import { browserConnection } from "../../lib/browser-connection";
import { orpcClient } from "../../lib/orpc";
import { logoutDestination, type SignInReason } from "../../lib/sign-in-path";
import { INLINE_LINK } from "../../sign-in/entry-ui";
import { LogoutDialog } from "../logout-dialog";
import type { BlockedWorkspace } from "../logout-guard";
import { type LeavePath, leaveAfterSignOut } from "./leave-browser";
import {
  discardAndLeave,
  type LogoutFlowDependencies,
  type LogoutFlowResult,
  startLogout,
} from "./logout-flow";
import type { OfflineRuntime } from "./offline-runtime";
import {
  endsOnlySession,
  logoutDependencies,
  plainLogoutDependencies,
  signOutFailedMessage,
} from "./logout-dependencies";
import { useOfflineRuntime } from "./runtime-context";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { cn } from "@/lib/utils";

/** Ends the session on the server: it is the sign-out that clears the cookie. */
async function signOutOnServer(): Promise<void> {
  // through the connection: a portal's 200 (no Worker mark) never passes for a cleared cookie
  const response = await browserConnection.fetch("/api/auth/sign-out", {
    body: "{}",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  if (!response.ok) {
    throw new Error("sign_out_failed");
  }
}

/** Revokes this installation on the server (ADR 0048, emenda); the flow decides what a failure means. */
async function revokeCurrentDevice(
  deviceId: string
): Promise<{ endedCurrentSession: boolean }> {
  const { endedCurrentSession } = await orpcClient.device.revokeCurrent({
    deviceId,
  });
  return { endedCurrentSession };
}

function dependenciesFor(
  runtime: OfflineRuntime | null,
  destination: LeavePath,
  endsWithoutRuntime: boolean
) {
  const effects = {
    leave: () => leaveAfterSignOut(destination),
    revoke: revokeCurrentDevice,
    signOut: signOutOnServer,
  };
  return endsOnlySession(runtime, endsWithoutRuntime)
    ? Promise.resolve(plainLogoutDependencies(effects))
    : logoutDependencies(runtime, effects);
}

interface LogoutOptions {
  /**
   * Without the offline runtime the control hides (there is no work of the device to protect). A screen that
   * must always offer a way out (the first access) sets this: the session then just ends.
   */
  endsWithoutRuntime?: boolean | undefined;
}

/**
 * The protected logout as a hook: "Sair" uses it to go home, the devices screen
 * to go to the sign-in screen (its "Entrar de novo" while the session is still
 * alive). Same guard, same dialog, only the destination changes.
 */
export function useLogout(
  destination: LeavePath,
  { endsWithoutRuntime = false }: LogoutOptions = {}
) {
  const runtime = useOfflineRuntime();
  const [blocked, setBlocked] = useState<BlockedWorkspace[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const dependencies = useCallback(
    () => dependenciesFor(runtime, destination, endsWithoutRuntime),
    [destination, endsWithoutRuntime, runtime]
  );

  const run = useCallback(
    async (
      action: (deps: LogoutFlowDependencies) => Promise<LogoutFlowResult>
    ) => {
      // cleared first so that the same message again is a new one, and is brought to view again
      setMessage(null);
      let deps: LogoutFlowDependencies | null = null;
      try {
        deps = await dependencies();
      } catch {
        // a namespace that could not be opened to look at: same as one that could not be read
      }
      if (!deps) {
        setMessage(
          "Não foi possível verificar o trabalho guardado neste aparelho agora. Tente novamente com conexão, depois que o app terminar de abrir."
        );
        return;
      }
      setBusy(true);
      setMessage(null);
      try {
        const result = await action(deps);
        if (result.status === "blocked") {
          setBlocked(result.blocked);
        } else if (result.status === "sign_out_failed") {
          setBlocked(null);
          setMessage(
            signOutFailedMessage(endsOnlySession(runtime, endsWithoutRuntime))
          );
        }
      } catch {
        setMessage("Não foi possível sair agora. Tente novamente.");
      } finally {
        setBusy(false);
      }
    },
    [dependencies, endsWithoutRuntime, runtime]
  );

  const handleLogout = useCallback(() => {
    run(startLogout).catch(() => undefined);
  }, [run]);
  const handleDiscard = useCallback(() => {
    run(discardAndLeave).catch(() => undefined);
  }, [run]);
  const handleCancel = useCallback(() => setBlocked(null), []);
  const handleAttention = useCallback(
    () => window.location.assign("/attention"),
    []
  );

  return {
    blocked,
    busy,
    cancel: handleCancel,
    discard: handleDiscard,
    message,
    showAttention: handleAttention,
    start: handleLogout,
  };
}

/** The state of a protected logout and what it does: what `useLogout` returns. */
export type Logout = ReturnType<typeof useLogout>;

interface LogoutNoticesProps {
  logout: Logout;
  /** On the page of attention, where "Ver Pendências" would go nowhere. */
  inAttentionPage?: boolean | undefined;
}

/**
 * What a logout has to say after "Sair": the message of a failure and the dialog of the work this device would lose.
 * It lives with the hook, never inside a menu that closes on the click: the answer
 * may come after the menu has closed, and a logout that failed must never be silent.
 */
export function LogoutNotices({
  logout,
  inAttentionPage = false,
}: LogoutNoticesProps) {
  const { blocked, busy, message } = logout;
  const blockedRef = useRef<HTMLDivElement>(null);
  const messageRef = useRef<HTMLDivElement>(null);
  // the warning may open in a part of the page that scrolls: bring it to view, with focus
  useEffect(() => {
    const shown = blocked ? blockedRef.current : messageRef.current;
    if (shown) {
      shown.scrollIntoView({ block: "nearest" });
      shown.focus();
    }
  }, [blocked, message]);
  // the button that was pressed goes disabled while the sign-out runs: the focus waits on the panel
  const { discard, start } = logout;
  const retryFromPanel = useCallback(() => {
    blockedRef.current?.focus();
    start();
  }, [start]);
  const discardFromPanel = useCallback(() => {
    blockedRef.current?.focus();
    discard();
  }, [discard]);
  return (
    <>
      {/* the menu that held "Sair" is closed by now: the state is said here, not only by a disabled item */}
      {busy ? (
        <p className={cn(SUPPORT_CLASS, "m-0")} role="status">
          Saindo…
        </p>
      ) : null}
      {message ? (
        <ResultAlert ref={messageRef} tone="error">
          {message}
        </ResultAlert>
      ) : null}
      {blocked ? (
        <div className="focus-ring" ref={blockedRef} tabIndex={-1}>
          <LogoutDialog
            blocked={blocked}
            busy={busy}
            errorMessage={null}
            onCancel={logout.cancel}
            onDiscard={discardFromPanel}
            onRetry={retryFromPanel}
            onShowAttention={inAttentionPage ? undefined : logout.showAttention}
          />
        </div>
      ) : null}
    </>
  );
}

/** "Ficar conectado" closes the panel where "Sair" stands in the page: the focus goes back to "Sair". */
function useKeepFocusOnSignOut(logout: Logout) {
  const signOutRef = useRef<HTMLButtonElement>(null);
  const { cancel } = logout;
  const keepSignedIn = useCallback(() => {
    cancel();
    signOutRef.current?.focus();
  }, [cancel]);
  return { logout: { ...logout, cancel: keepSignedIn }, signOutRef };
}

interface LogoutControlProps {
  /** Why the person is signing out, when the next stop is the sign-in screen (AC-43). */
  reason?: SignInReason | undefined;
  /** Where to come back to after signing in again. Not valid, or no reason: "Sair" goes to the start. */
  returnTo?: string | undefined;
  /** "ghost" where "Sair" stands among other quiet buttons (the foot of the closed store). */
  variant?: "ghost" | "outline";
}

/** "Sair" as a button with its notices under it, with a logout of its own: the acceptance and the closed store. */
export function LogoutControl({
  reason,
  returnTo,
  variant = "outline",
}: LogoutControlProps = {}) {
  const logout = useLogout(
    reason ? logoutDestination({ reason, returnTo }) : "/"
  );
  return <LogoutButton logout={logout} variant={variant} />;
}

/**
 * "Sair" (ADR 0039) protects the queue, then ends the session. The button only exists while the offline runtime is on,
 * because that is when a device holds work no one else has; the first access offers its own (`endsWithoutRuntime`).
 */
function LogoutButton({
  logout: plain,
  variant,
}: {
  logout: Logout;
  variant: "ghost" | "outline";
}) {
  const runtime = useOfflineRuntime();
  const { logout, signOutRef } = useKeepFocusOnSignOut(plain);
  if (!runtime) {
    return null;
  }
  return (
    <div className="grid gap-2">
      <Button
        className={variant === "outline" ? "w-full" : undefined}
        disabled={logout.busy}
        onClick={logout.start}
        ref={signOutRef}
        type="button"
        variant={variant}
      >
        <LogOutIcon aria-hidden="true" />
        Sair
      </Button>
      <LogoutNotices logout={logout} />
    </div>
  );
}

/**
 * Whose account this is and the way out of it, as a line of text: "Entrou como … Não é você? Sair." The first
 * access and the acceptance, which stand outside the shell, have it instead of a button the width of the card
 * next to the main action. "Sair" and the notices are the protected logout; the line is out of the page with the
 * offline runtime off, unless the screen must always offer the way out (`endsWithoutRuntime`).
 */
export function SignedInAs({
  endsWithoutRuntime = false,
}: {
  endsWithoutRuntime?: boolean;
}) {
  const email = useSignedInEmail();
  const runtime = useOfflineRuntime();
  const { logout, signOutRef } = useKeepFocusOnSignOut(
    useLogout("/", { endsWithoutRuntime })
  );
  if (!(runtime || endsWithoutRuntime)) {
    return null;
  }
  return (
    <div className="grid gap-2">
      <p className={cn(SUPPORT_CLASS, "m-0")}>
        {email ? (
          <>
            Entrou como{" "}
            <span className="text-foreground [overflow-wrap:anywhere]">
              {email}
            </span>
            .{" "}
          </>
        ) : null}
        <span className="whitespace-nowrap">
          {email ? "Não é você?" : "Não é a sua conta?"}{" "}
          <button
            className={`${INLINE_LINK} touch-hit`}
            disabled={logout.busy}
            onClick={logout.start}
            ref={signOutRef}
            type="button"
          >
            Sair
          </button>
          .
        </span>
      </p>
      <LogoutNotices logout={logout} />
    </div>
  );
}
