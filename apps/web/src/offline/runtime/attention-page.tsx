import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import { useCallback, useEffect, useRef, useState } from "react";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { navigateInApp } from "../../app-shell/address";
import { PageLoading } from "../../app-shell/page-loading";
import { variantFullLabel } from "../../inventory/stock-target";
import { canManageBilling } from "../../lib/billing-access";
import { useCurrentOrganization } from "../../lib/current-organization";
import { browserStorage } from "../../lib/current-organization-model";
import { focusIsLost } from "../../lib/focus";
import { orpcClient } from "../../lib/orpc";
import { readWithRetry } from "../../lib/read-with-retry";
import { signInPath } from "../../lib/sign-in-path";
import { sessionStorageOrNull } from "../../sales/sale-attempt-storage";
import { readSaleDraft, writeSaleDraft } from "../../sales/sale-draft-storage";
import {
  chunkIds,
  lineBalancesRequest,
} from "../../sales/sale-variant-picker-model";
import {
  type AttentionItem,
  type AttentionSummary,
  buildAttention,
  type CardLine,
  discardAttentionItem,
  resubmitAttentionItem,
  saleLineTexts,
  stockProductTexts,
} from "../attention";
import {
  type AttentionError,
  AttentionFrame,
  AttentionPanel,
  type AttentionSettled,
  AttentionStateCard,
  AttentionUnavailable,
  commandButtonId,
  type RedoProblem,
  signInAgainButtonId,
} from "../attention-panel";
import { localStockEntries, readLocalCatalog } from "../local-stock-entries";
import type { NamespaceKey } from "../namespace";
import type { Outbox } from "../outbox/outbox";
import {
  buildRedoDraft,
  REDO_ALREADY_MESSAGE,
  REDO_BLOCKED_MESSAGE,
  REDO_BUSY_MESSAGE,
  REDO_FAILED_MESSAGE,
  REDO_OFFLINE_MESSAGE,
  REDO_UNREADABLE_MESSAGE,
  variantIdsOf,
} from "../sale-redo";
import {
  pruneSaleRedos,
  readSaleRedos,
  redoneCommandIds,
  startSaleRedo,
} from "../sale-redo-storage";
import { LogoutNotices, useLogout } from "./logout-control";
import type { OfflineRuntime } from "./offline-runtime";
import { useOfflineRuntime, useRuntimeSnapshot } from "./runtime-context";

const READ_ERROR_ID = "attention-read-error";
const TITLE_ID = "attention-title";
const READ_FAILED_MESSAGE =
  "Não foi possível ler as pendências deste aparelho.";
const READING_LABEL = "Conferindo as pendências…";
const SALE_PATH = "/sales";
const newId = () => crypto.randomUUID();

/** The catalog and balance of each variant of the refused sale, as the server has them now. */
async function readLineEntries(
  organizationId: string,
  variantIds: readonly string[],
  isCurrent: () => boolean
): Promise<InventoryBalanceEntryReadModel[]> {
  const pages = await Promise.all(
    chunkIds(variantIds).map((chunk) =>
      readWithRetry(
        (signal) =>
          orpcClient.inventory.listBalances(
            lineBalancesRequest(organizationId, chunk),
            { signal }
          ),
        { isCurrent }
      )
    )
  );
  return pages.flatMap((page) => page.entries);
}

/** What the tab already holds in Vender: nothing, the redo of this refused sale, or another sale in progress. */
function openDraftOf(
  refusedCommandId: string,
  organizationId: string,
  namespaceKey: NamespaceKey,
  timezone: string | null
): "mine" | "none" | "other" {
  const draft = readSaleDraft(
    sessionStorageOrNull(),
    organizationId,
    new Date(),
    timezone
  );
  if (draft.kind !== "restored") {
    return "none";
  }
  const mine = readSaleRedos(browserStorage(), namespaceKey).some(
    (redo) =>
      redo.refusedCommandId === refusedCommandId &&
      redo.redoneCommandId === null &&
      redo.startedAt === draft.draft.startedAt
  );
  return mine ? "mine" : "other";
}

type RedoOutcome =
  | "abandoned"
  | "opened"
  | { lines?: RedoProblem["lines"]; message: string };

/**
 * Fills the draft of Vender with a refused sale, once the server confirms that every line can be sold as it was.
 * Nothing is removed from the queue; "opened" says Vender may be shown. "abandoned" says the screen no longer wants
 * the answer (the person left, or changed store, while the server was read): nothing was written.
 */
export async function redoSale(
  refusedCommandId: string,
  outbox: Outbox,
  organizationId: string,
  namespaceKey: NamespaceKey,
  timezone: string | null,
  isCurrent: () => boolean = () => true
): Promise<RedoOutcome> {
  const { commands } = await outbox.snapshot();
  const command = commands.find(
    (candidate) => candidate.commandId === refusedCommandId
  );
  if (!command) {
    return { message: REDO_FAILED_MESSAGE };
  }
  const open = openDraftOf(
    refusedCommandId,
    organizationId,
    namespaceKey,
    timezone
  );
  if (open !== "none") {
    return open === "mine" ? "opened" : { message: REDO_BUSY_MESSAGE };
  }
  let entries: InventoryBalanceEntryReadModel[];
  try {
    entries = await readLineEntries(
      organizationId,
      variantIdsOf(command),
      isCurrent
    );
  } catch {
    return isCurrent() ? { message: REDO_OFFLINE_MESSAGE } : "abandoned";
  }
  if (!isCurrent()) {
    return "abandoned";
  }
  // the read can take seconds: the person may have started another sale meanwhile
  const openNow = openDraftOf(
    refusedCommandId,
    organizationId,
    namespaceKey,
    timezone
  );
  if (openNow !== "none") {
    return openNow === "mine" ? "opened" : { message: REDO_BUSY_MESSAGE };
  }
  const built = buildRedoDraft(command, entries, newId);
  if (built.kind === "unreadable") {
    return { message: REDO_UNREADABLE_MESSAGE };
  }
  if (built.kind === "blocked") {
    return { lines: built.problems, message: REDO_BLOCKED_MESSAGE };
  }
  const startedAt = new Date().toISOString();
  if (
    !startSaleRedo(browserStorage(), namespaceKey, refusedCommandId, startedAt)
  ) {
    return { message: REDO_ALREADY_MESSAGE };
  }
  writeSaleDraft(sessionStorageOrNull(), organizationId, {
    form: built.form,
    startedAt,
    updatedAt: startedAt,
  });
  const written = readSaleDraft(
    sessionStorageOrNull(),
    organizationId,
    new Date(),
    timezone
  );
  return written.kind === "restored"
    ? "opened"
    : { message: REDO_FAILED_MESSAGE };
}

/** "Sair e entrar de novo": the queue is protected first, then the sign-in screen brings the person back here. */
const SIGN_IN_AGAIN = signInPath({ reason: "saiu", returnTo: "/attention" });

/** The list of one read of the queue, numbered in the order the reads began. */
interface TicketedRead {
  summary: AttentionSummary;
  ticket: number;
}

interface SummaryRead {
  failed: boolean;
  organizationId: string;
  summary: AttentionSummary | null;
}

/**
 * What the screen knows of the queue: not read yet (`summary` null, not failed), read, or not readable. A list that is
 * already on the screen stays when a later read fails; the list of another store never shows for this one, and the
 * answer of a read that left with the previous store is dropped.
 */
function useSummaryRead(
  readSummary: () => Promise<AttentionSummary | null>,
  organizationId: string,
  trigger: unknown,
  phase: string | undefined
) {
  const [read, setRead] = useState<SummaryRead | null>(null);
  const [retryingFor, setRetryingFor] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<"button" | "title" | null>(
    null
  );
  const retryingNow = useRef<string | null>(null);
  const shownOrganization = useRef(organizationId);
  useEffect(() => {
    shownOrganization.current = organizationId;
  }, [organizationId]);
  const readsBegun = useRef(0);
  const shownTicket = useRef(0);
  const ticketedRead = useCallback(async (): Promise<TicketedRead | null> => {
    readsBegun.current += 1;
    const ticket = readsBegun.current;
    const summary = await readSummary();
    return summary ? { summary, ticket } : null;
  }, [readSummary]);
  // reads can answer out of order: one that began before the list on screen would bring back a card that left
  const accept = useCallback(
    ({ summary, ticket }: TicketedRead) => {
      if (
        shownOrganization.current === organizationId &&
        ticket > shownTicket.current
      ) {
        shownTicket.current = ticket;
        setRead({ failed: false, organizationId, summary });
      }
    },
    [organizationId]
  );
  const fail = useCallback(() => {
    if (shownOrganization.current === organizationId) {
      setRead((previous) =>
        previous?.organizationId === organizationId && previous.summary
          ? previous
          : { failed: true, organizationId, summary: null }
      );
    }
  }, [organizationId]);
  useEffect(() => {
    let current = true;
    ticketedRead()
      .then((next) => {
        if (current && next) {
          // the notice leaves with this read: a focus that sat on its button goes to the title, as after a press
          const heldTheNotice = document
            .getElementById(READ_ERROR_ID)
            ?.contains(document.activeElement);
          accept(next);
          if (heldTheNotice) {
            setFocusRequest("title");
          }
        }
      })
      .catch(() => {
        if (current) {
          fail();
        }
      });
    return () => {
      current = false;
    };
    // the figures change whenever the queue does, and the context of the queue appears with the ready phase
  }, [ticketedRead, accept, fail, trigger, phase]);
  const retry = useCallback(() => {
    if (retryingNow.current === organizationId) {
      return;
    }
    retryingNow.current = organizationId;
    setRetryingFor(organizationId);
    ticketedRead()
      .catch(() => null)
      .then((next) => {
        if (retryingNow.current === organizationId) {
          retryingNow.current = null;
        }
        setRetryingFor((previous) =>
          previous === organizationId ? null : previous
        );
        if (shownOrganization.current !== organizationId) {
          return;
        }
        if (next) {
          accept(next);
        } else {
          fail();
        }
        setFocusRequest(next ? "title" : "button");
      });
  }, [accept, fail, organizationId, ticketedRead]);
  // the focus moves after the commit that took the notice off or kept it, never at a guessed time
  useEffect(() => {
    if (!focusRequest) {
      return;
    }
    setFocusRequest(null);
    if (!focusIsLost()) {
      return;
    }
    const target =
      focusRequest === "title"
        ? document.getElementById(TITLE_ID)
        : document.getElementById(READ_ERROR_ID)?.querySelector("button");
    target?.focus();
  }, [focusRequest]);
  const mine = read?.organizationId === organizationId ? read : null;
  return {
    accept,
    failed: mine?.failed ?? false,
    read: ticketedRead,
    retry,
    retrying: retryingFor === organizationId,
    summary: mine?.summary ?? null,
  };
}

/**
 * What each refused sale had and which product each refused stock movement is about, named by the catalog on this
 * device, read only while there is one of them. The cards never wait for it: until it answers, and when it fails, they
 * are drawn without those names. A copy that is not complete yet (`bootstrapped` false) is not read: it would call
 * every product gone.
 */
function useCardProducts(
  runtime: OfflineRuntime | null,
  organizationId: string,
  summary: AttentionSummary | null,
  { bootstrapped, dataVersion }: { bootstrapped: boolean; dataVersion: number }
) {
  const [read, setRead] = useState<{
    organizationId: string;
    saleLines: ReadonlyMap<string, readonly CardLine[]>;
    stockProducts: ReadonlyMap<string, string>;
    variantNames: ReadonlyMap<string, string>;
  } | null>(null);
  useEffect(() => {
    const context = runtime?.context();
    const items = summary?.items ?? [];
    if (
      !bootstrapped ||
      context?.organizationId !== organizationId ||
      !items.some((item) => item.saleLines || item.stockVariantId)
    ) {
      return;
    }
    let current = true;
    readLocalCatalog(context.writer, context.outbox)
      .then((rows) => {
        if (current) {
          const names = new Map(
            localStockEntries(rows).map((entry) => [
              entry.variantId,
              variantFullLabel(entry),
            ])
          );
          setRead({
            organizationId,
            saleLines: saleLineTexts(items, names),
            stockProducts: stockProductTexts(items, names),
            variantNames: names,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
    // the catalog on the device changes with each sync and each write of a screen
  }, [runtime, organizationId, summary, bootstrapped, dataVersion]);
  return read?.organizationId === organizationId ? read : undefined;
}

const NONE_RUNNING: ReadonlySet<string> = new Set();
/** The last action of the person when it was "Sair e entrar de novo", which runs no command of a card. */
const SIGN_OUT = Symbol("sign out");

/**
 * The commands under way, one per card. The ref answers a second tap that arrives before the screen is drawn again;
 * the state is what the cards are drawn from.
 */
function useRunningCommands() {
  const running = useRef(new Set<string>());
  const lastActed = useRef<string | typeof SIGN_OUT | null>(null);
  const signOuts = useRef(0);
  const [busy, setBusy] = useState(NONE_RUNNING);
  const start = useCallback((commandId: string) => {
    if (running.current.has(commandId)) {
      return false;
    }
    running.current.add(commandId);
    lastActed.current = commandId;
    setBusy(new Set(running.current));
    return true;
  }, []);
  const end = useCallback((commandId: string) => {
    running.current.delete(commandId);
    setBusy(new Set(running.current));
  }, []);
  const startSignOut = useCallback(() => {
    lastActed.current = SIGN_OUT;
    signOuts.current += 1;
  }, []);
  /** Answers, when asked later, whether "Sair e entrar de novo" was tapped since this call. */
  const watchSignOut = useCallback(() => {
    const before = signOuts.current;
    return () => signOuts.current !== before;
  }, []);
  /**
   * The end of this command leaves the focus to the card the person acted on last: that one is still under way, or
   * its own end (`pending`) is still waiting for the screen to be drawn. After "Sair e entrar de novo" it always
   * does: every command under way is older than that tap, and the sign-out never ends here.
   */
  const yieldsFocus = useCallback(
    (commandId: string, pending: string | undefined) => {
      const last = lastActed.current;
      return (
        last !== null &&
        last !== commandId &&
        (last === SIGN_OUT || running.current.has(last) || pending === last)
      );
    },
    []
  );
  return { busy, end, start, startSignOut, watchSignOut, yieldsFocus };
}

const without = <T extends { commandId: string }>(
  notices: readonly T[],
  commandId: string
) => notices.filter((notice) => notice.commandId !== commandId);

/**
 * The page of operations that need attention (ADR 0038), over the runtime's real
 * outbox. It re-reads the queue whenever the runtime's figures change, so a sync
 * that clears or refuses something is reflected at once.
 */
export function AttentionPage() {
  const runtime = useOfflineRuntime();
  const snapshot = useRuntimeSnapshot();
  const { billingSelfService, organization, organizationId } =
    useCurrentOrganization();
  const subscriptionAvailable = canManageBilling(
    billingSelfService,
    organization.role
  );
  const canAdjustStock = hasCapabilityForRole(
    organization.role,
    "inventory:adjust"
  );
  const [redoProblems, setRedoProblems] = useState<readonly RedoProblem[]>([]);
  const [errors, setErrors] = useState<readonly AttentionError[]>([]);
  const { busy, end, start, startSignOut, watchSignOut, yieldsFocus } =
    useRunningCommands();
  const [settled, setSettled] = useState<AttentionSettled | null>(null);
  const clearSettled = useCallback(() => setSettled(null), []);
  const settle = useCallback(
    (next: AttentionSettled) =>
      setSettled((pending) =>
        yieldsFocus(next.commandId, pending?.commandId) ? pending : next
      ),
    [yieldsFocus]
  );
  const logout = useLogout(SIGN_IN_AGAIN);
  const screen = useRef<{ left: boolean }>({ left: false });
  useEffect(() => {
    const mine = { left: false };
    screen.current = mine;
    return () => {
      mine.left = true;
    };
  }, [organizationId]);

  const counts = snapshot?.counts;
  const readSummary =
    useCallback(async (): Promise<AttentionSummary | null> => {
      const context = runtime?.context();
      const namespaceKey = runtime?.namespaceKey(organizationId) ?? null;
      if (!(context && namespaceKey)) {
        return null;
      }
      const queue = await context.outbox.snapshot();
      pruneSaleRedos(
        browserStorage(),
        namespaceKey,
        new Set(queue.commands.map((command) => command.commandId))
      );
      return buildAttention(
        queue,
        redoneCommandIds(
          readSaleRedos(browserStorage(), namespaceKey),
          queue.commands
        ),
        { subscriptionAvailable }
      );
    }, [runtime, organizationId, subscriptionAvailable]);
  const {
    accept,
    failed: readFailed,
    read,
    retry,
    retrying,
    summary,
  } = useSummaryRead(readSummary, organizationId, counts, snapshot?.phase);
  const products = useCardProducts(runtime, organizationId, summary, {
    bootstrapped: snapshot?.bootstrapped ?? false,
    dataVersion: snapshot?.dataVersion ?? 0,
  });

  const resolve = useCallback(
    async (
      item: AttentionItem,
      work: () => Promise<void>,
      message: string,
      kind: "discard" | "resubmit"
    ) => {
      if (!start(item.commandId)) {
        return;
      }
      setErrors((shown) => without(shown, item.commandId));
      let failed = false;
      try {
        await work();
        await runtime?.refreshCounts();
        runtime?.syncNow().catch(() => undefined);
      } catch {
        failed = true;
        setErrors((shown) => [
          ...without(shown, item.commandId),
          { commandId: item.commandId, message },
        ]);
      }
      // the card leaves with this read, so the focus is put back after it, not when the command ends
      const fresh = failed ? null : await read().catch(() => null);
      end(item.commandId);
      if (fresh) {
        accept(fresh);
      }
      settle({
        buttonId: commandButtonId(item, kind),
        commandId: item.commandId,
        failed,
      });
    },
    [accept, end, read, runtime, settle, start]
  );

  const handleDiscard = useCallback(
    (item: AttentionItem) => {
      const context = runtime?.context();
      if (context) {
        resolve(
          item,
          () => discardAttentionItem(item, context),
          "Não foi possível descartar. Tente novamente.",
          "discard"
        ).catch(() => undefined);
      }
    },
    [resolve, runtime]
  );
  const handleResubmit = useCallback(
    (item: AttentionItem) => {
      const context = runtime?.context();
      if (context) {
        resolve(
          item,
          () => resubmitAttentionItem(item, context),
          "Não foi possível reenviar. Tente novamente.",
          "resubmit"
        ).catch(() => undefined);
      }
    },
    [resolve, runtime]
  );
  const handleRedo = useCallback(
    (item: AttentionItem) => {
      const context = runtime?.context();
      const namespaceKey = runtime?.namespaceKey(organizationId) ?? null;
      if (!(context && namespaceKey && start(item.commandId))) {
        return;
      }
      setRedoProblems((shown) => without(shown, item.commandId));
      setErrors((shown) => without(shown, item.commandId));
      const scope = screen.current;
      const askedToLeave = watchSignOut();
      redoSale(
        item.commandId,
        context.outbox,
        organizationId,
        namespaceKey,
        organization.timezone,
        () => !scope.left
      )
        .catch((): RedoOutcome => ({ message: REDO_FAILED_MESSAGE }))
        .then((outcome) => {
          if (outcome === "abandoned") {
            return;
          }
          if (outcome === "opened") {
            // the sale stays filled in Vender, but the screen that says what leaving would lose is not taken away
            if (!askedToLeave()) {
              navigateInApp(SALE_PATH);
            }
            return;
          }
          setRedoProblems((shown) => [
            ...without(shown, item.commandId),
            {
              commandId: item.commandId,
              lines: outcome.lines ?? [],
              message: outcome.message,
            },
          ]);
          settle({
            buttonId: commandButtonId(item, "redo"),
            commandId: item.commandId,
            failed: true,
          });
        })
        .finally(() => end(item.commandId));
    },
    [
      end,
      organization.timezone,
      organizationId,
      runtime,
      settle,
      start,
      watchSignOut,
    ]
  );
  const { blocked, start: startLogout } = logout;
  const signInFrom = useRef<string | null>(null);
  const wasBlocked = useRef<boolean>(false);
  const handleSignInAgain = useCallback(
    (item: AttentionItem) => {
      signInFrom.current = item.commandId;
      setErrors((shown) => without(shown, item.commandId));
      startSignOut();
      startLogout();
    },
    [startLogout, startSignOut]
  );
  // the panel that said what the sign-out would lose is gone once the person keeps the session: the focus goes back to
  // the button that asked
  useEffect(() => {
    if (blocked) {
      wasBlocked.current = true;
    } else if (wasBlocked.current && signInFrom.current) {
      wasBlocked.current = false;
      document.getElementById(signInAgainButtonId(signInFrom.current))?.focus();
    }
  }, [blocked]);

  if (!(runtime && snapshot)) {
    return (
      <AttentionFrame>
        <AttentionStateCard>
          O uso sem conexão não está ativo neste aparelho.
        </AttentionStateCard>
      </AttentionFrame>
    );
  }
  if (snapshot.phase === "unavailable") {
    return <AttentionUnavailable reason={snapshot.reason} />;
  }
  if (snapshot.phase !== "ready") {
    return (
      <PageLoading label="Preparando o uso sem conexão…" announce={false} />
    );
  }
  const notices = <LogoutNotices inAttentionPage logout={logout} />;
  if (!summary) {
    if (!readFailed) {
      return <PageLoading announce={false} label={READING_LABEL} />;
    }
    return (
      <AttentionFrame withHelp={false}>
        <div id={READ_ERROR_ID}>
          <ReadErrorNotice
            busy={retrying}
            message={READ_FAILED_MESSAGE}
            onRetry={retry}
          />
        </div>
        {notices}
      </AttentionFrame>
    );
  }
  return (
    <AttentionPanel
      busyCommandIds={busy}
      canAdjustStock={canAdjustStock}
      error={errors}
      notices={notices}
      onDiscard={handleDiscard}
      onRedo={handleRedo}
      onResubmit={handleResubmit}
      onSignInAgain={handleSignInAgain}
      redoProblem={redoProblems}
      saleLines={products?.saleLines}
      onSettledHandled={clearSettled}
      settled={settled}
      signingOut={logout.busy}
      stockProducts={products?.stockProducts}
      summary={summary}
      variantNames={products?.variantNames}
    />
  );
}
