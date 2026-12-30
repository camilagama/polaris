import LogOutIcon from "lucide-react/dist/esm/icons/log-out";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import { ResultAlert } from "@/ui/result-notice";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useSignedInEmail } from "../../app-shell/signed-in-email";
import { canManageBilling } from "../../lib/billing-access";
import { browserConnection } from "../../lib/browser-connection";
import {
  closedStoreQuery,
  isClosedStorePath,
} from "../../lib/closed-store-path";
import {
  browserStorage,
  readOrganizationsCache,
} from "../../lib/current-organization-model";
import {
  type CurrentStore,
  CurrentStoreContext,
} from "../../lib/current-store-context";
import { orpcClient } from "../../lib/orpc";
import { logoutDestination, type SignInReason } from "../../lib/sign-in-path";
import {
  closedStoresBeside,
  readClosedStores,
} from "../../organization/closed-stores-memory";
import {
  readSaleAttemptState,
  sessionStorageOrNull,
} from "../../sales/sale-attempt-storage";
import { peekSaleDraft } from "../../sales/sale-draft-storage";
import { INLINE_LINK } from "../../sign-in/entry-ui";
import type { BlockedWorkspace, LogoutUnsent } from "../logout-guard";
import { type LeavePath, leaveAfterSignOut } from "./leave-browser";
import {
  endsOnlySession,
  logoutDependencies,
  plainLogoutDependencies,
  signOutFailedMessage,
} from "./logout-dependencies";
import {
  discardAndLeave,
  type LogoutFlowDependencies,
  type LogoutFlowResult,
  startLogout,
} from "./logout-flow";
import { BlockedPanel, useKeepFocusOnSignOut } from "./logout-panel";
import type { OfflineRuntime } from "./offline-runtime";
import { useOfflineRuntime } from "./runtime-context";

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

/**
 * Whether this store has a sale sent with no answer, alive as Vender would read it: its cart in the draft keeps it
 * past the age limit. A read that fails never keeps the person from leaving.
 */
function hasUnansweredSale(store: CurrentStore | null): boolean {
  if (!store) {
    return false;
  }
  try {
    const storage = sessionStorageOrNull();
    const now = new Date();
    const draft = peekSaleDraft(
      storage,
      store.organizationId,
      now,
      store.timezone
    );
    const attempt = readSaleAttemptState(
      storage,
      store.organizationId,
      now,
      draft.kind === "restored" ? draft.draft.startedAt : null
    );
    return attempt?.unsettled === true;
  } catch {
    return false;
  }
}

/**
 * The rows of the panel by the name of each store, from what the device already holds (the store on screen, the
 * stores listed last and the closed ones). A store with no name here is never told by its identifier. Only the
 * store on screen can be sent from here: every other row is marked as such, all of them with no store on screen.
 */
function namedByStore(
  blocked: readonly BlockedWorkspace[],
  current: CurrentStore | null,
  runtime: OfflineRuntime | null
): BlockedWorkspace[] {
  const storage = browserStorage();
  const listed = readOrganizationsCache(storage);
  const closed = readClosedStores(storage);
  const remembered = [...listed, ...closed];
  const onClosedPanel = isClosedStorePath(window.location.pathname);
  // the list of active stores drops a closure undone elsewhere. The panel of a closed store reads closures and not
  // that list, which may then be the older of the two: it does not count there for the store in the address, nor for
  // any store when the address has none
  const readByPanel = onClosedPanel
    ? closedStoreQuery(window.location.search).storeId
    : null;
  const stillClosed =
    onClosedPanel && readByPanel === null
      ? closed
      : closedStoresBeside(
          closed,
          listed.map(({ id }) => id).filter((id) => id !== readByPanel)
        );
  const offerClosedPanel = browserConnection.isOnline() && !onClosedPanel;

  const reasonKnown = (
    organizationId: string,
    unsent: LogoutUnsent | undefined
  ): LogoutUnsent | undefined => {
    const barrier = runtime?.sendBarrier(organizationId);
    if (
      barrier === "closed" ||
      stillClosed.some(({ id }) => id === organizationId)
    ) {
      return offerClosedPanel ? "closed_see" : "closed";
    }
    // only a send that did not start is the plan's doing: offline and refused rows keep saying so
    if (barrier === "plan" && unsent === "not_started" && current) {
      return canManageBilling(current.billingSelfService, current.role)
        ? "plan_manager"
        : "plan";
    }
    return unsent;
  };

  return blocked.map((item) => {
    const { organizationId } = item;
    if (organizationId === undefined) {
      return item;
    }
    if (organizationId === current?.organizationId) {
      return {
        ...item,
        label: current.name,
        unsent: reasonKnown(organizationId, item.unsent),
      };
    }
    const other = {
      ...item,
      unsent: reasonKnown(organizationId, "other_store"),
    };
    const name = remembered.find(({ id }) => id === organizationId)?.name;
    if (name === undefined) {
      return { ...other, label: "Outra loja" };
    }
    // with no store on screen, there is none for this one to be other than
    return { ...other, label: current ? `${name} (outra loja)` : name };
  });
}

/** "Sair" stopped to ask about a sale with no answer: this is the person's yes. */
export interface UnansweredSale {
  leaveAnyway: () => void;
}

interface LogoutOptions {
  /**
   * Without the runtime the session just ends. A screen passes it only where nothing of the device can be lost:
   * in a build without offline use (`!OFFLINE_RUNTIME_ENABLED`), and in the first access, which has no store yet.
   * Never as an answer to a queue that could not be read.
   */
  endsWithoutRuntime?: boolean | undefined;
}

/**
 * The protected logout as a hook: "Sair" uses it to go home, the devices screen
 * to go to the sign-in screen (its "Entrar de novo" while the session is still
 * alive). Same guard, same dialogs, only the destination changes.
 */
export function useLogout(
  destination: LeavePath,
  { endsWithoutRuntime = false }: LogoutOptions = {}
) {
  const runtime = useOfflineRuntime();
  const store = useContext(CurrentStoreContext);
  // what stands between "Sair" and the end of the session: work to send, or a sale the person has to hear about
  const [blocked, setBlocked] = useState<
    BlockedWorkspace[] | UnansweredSale | null
  >(null);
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
      // at once: while the device is read, "Ficar conectado" and a second tap must not answer
      setBusy(true);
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
        setBusy(false);
        return;
      }
      try {
        const result = await action(deps);
        if (result.status === "blocked") {
          setBlocked(result.blocked);
        } else if (result.status === "held") {
          setBlocked({
            // the queue is checked again, the sale is not asked about again
            leaveAnyway: () => {
              run(startLogout).catch(() => undefined);
            },
          });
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

  // named as drawn and not as answered: the store of the screen may load with the panel open. Kept between those
  // changes, since leaving forgets the names before the page is gone
  const screenRow =
    Array.isArray(blocked) && store
      ? blocked.find((row) => row.organizationId === store.organizationId)
      : undefined;
  const barrier = screenRow?.organizationId
    ? runtime?.sendBarrier(screenRow.organizationId)
    : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `barrier` is what the runtime has heard since, read through `runtime`
  const rows = useMemo(
    () =>
      Array.isArray(blocked)
        ? namedByStore(blocked, store, runtime)
        : undefined,
    [barrier, blocked, runtime, store]
  );

  const handleLogout = useCallback(() => {
    run((deps) =>
      startLogout({
        ...deps,
        holdBeforePurge: () => hasUnansweredSale(store),
      })
    ).catch(() => undefined);
  }, [run, store]);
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
    /** The rows of `blocked` to draw. `blocked` stays as answered: the focus of the panel follows it. */
    rows,
    showAttention: handleAttention,
    start: handleLogout,
  };
}

/** The state of a protected logout and what it does: what `useLogout` returns. Without `rows`, `blocked` is drawn. */
export type Logout = Omit<ReturnType<typeof useLogout>, "rows"> & {
  rows?: BlockedWorkspace[] | undefined;
};

interface LogoutNoticesProps {
  /** On the page of attention, where "Ver Pendências" would go nowhere. */
  inAttentionPage?: boolean | undefined;
  logout: Logout;
}

/**
 * What a logout has to say after "Sair": the message of a failure and the dialog of what leaving would lose.
 * It lives with the hook, never inside a menu that closes on the click: the answer
 * may come after the menu has closed, and a logout that failed must never be silent.
 */
export function LogoutNotices({
  logout,
  inAttentionPage = false,
}: LogoutNoticesProps) {
  const { blocked, busy, message } = logout;
  const messageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message && !blocked) {
      messageRef.current?.scrollIntoView({ block: "nearest" });
      messageRef.current?.focus();
    }
  }, [blocked, message]);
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
      <BlockedPanel inAttentionPage={inAttentionPage} logout={logout} />
    </>
  );
}

interface LogoutControlProps {
  endsWithoutRuntime?: boolean | undefined;
  /** Why the person is signing out, when the next stop is the sign-in screen (AC-43). */
  reason?: SignInReason | undefined;
  /** Where to come back to after signing in again. Not valid, or no reason: "Sair" goes to the start. */
  returnTo?: string | undefined;
  /** "ghost" where "Sair" stands among other quiet buttons (the foot of the closed store). */
  variant?: "ghost" | "outline";
}

/** "Sair" as a button with its notices under it, with a logout of its own: the acceptance and the closed store. */
export function LogoutControl({
  endsWithoutRuntime = false,
  reason,
  returnTo,
  variant = "outline",
}: LogoutControlProps = {}) {
  const logout = useLogout(
    reason ? logoutDestination({ reason, returnTo }) : "/",
    { endsWithoutRuntime }
  );
  return (
    <LogoutButton
      endsWithoutRuntime={endsWithoutRuntime}
      logout={logout}
      variant={variant}
    />
  );
}

/**
 * "Sair" (ADR 0039) protects the queue, then ends the session. Without the runtime the button exists only where the
 * screen says the session just ends (`endsWithoutRuntime`).
 */
function LogoutButton({
  endsWithoutRuntime,
  logout: plain,
  variant,
}: {
  endsWithoutRuntime: boolean;
  logout: Logout;
  variant: "ghost" | "outline";
}) {
  const runtime = useOfflineRuntime();
  const { logout, signOutRef } = useKeepFocusOnSignOut(plain);
  if (!(runtime || endsWithoutRuntime)) {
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
 * next to the main action. "Sair" and the notices are the protected logout; without the runtime the line is out of
 * the page, unless the screen says the session just ends (`endsWithoutRuntime`).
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
