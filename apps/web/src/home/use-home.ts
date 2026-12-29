import type { GoalReadModel } from "@polaris/contracts";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  browserConnection,
  useConnectionReturn,
  workerAnswers,
} from "../lib/browser-connection";
import { isNoAnswer } from "../lib/connection";
import { browserStorage } from "../lib/current-organization-model";
import { calendarDayInTimezone } from "../lib/dates";
import { orpcClient } from "../lib/orpc";
import {
  clearOrganizationResultCopies,
  isPeriodSummary,
  type StoredPeriodSummary,
  TOP_PRODUCTS,
  writePeriodSummaryCache,
} from "../lib/period-summary-cache";
import { readWithRetry } from "../lib/read-with-retry";
import { isLegalAcceptanceRefusal, rpcErrorCode } from "../lib/rpc-error";
import {
  sentFromQueueVersion,
  subscribeSentFromQueue,
} from "../lib/sent-from-queue";
import { isSigningOut } from "../lib/sign-out";
import { OFFLINE_RUNTIME_ENABLED } from "../offline/runtime/enabled";
import { isSessionOver } from "../offline/runtime/session-ended";
import {
  type FirstStepsFacts,
  rememberFirstSteps,
} from "../app-shell/first-steps";
import { type HomeCopy, writeHomeCopy } from "./home-copy";
import {
  checklistOf,
  knowsLargeCatalog,
  lowStockPage,
  rememberLargeCatalog,
  stockOf,
  unknownCostPage,
  WIDE_LIMIT,
  type WideEntry,
  wholeCatalog,
} from "./home-inventory";
import {
  type BalancesPage,
  homePeriods,
  homeReads,
  msUntilNextMidnight,
  noSaleCounted,
  pickGoal,
  shouldRefreshOnReturn,
  storeToday,
} from "./home-model";
import {
  type DailySeries,
  isDailySeries,
  rhythmPeriod,
} from "./home-rhythm-model";
import {
  rememberPreviousWindow,
  reusablePreviousWindow,
} from "./previous-window-copy";
import { todaysRhythmCopy, writeRhythmCopy } from "./rhythm-copy";

/**
 * The reads of the Início: A and B (the figures), G (the goals) and the wide list of the stock (up to 100 variants,
 * which gives S, no stock, C, no cost, and the checklist's P and E when it is the whole catalog) in parallel; V (the
 * checklist's sale) once A counted no sale and, past 100 variants, the filtered reads of P and E after it, and of S and
 * C after the wide list (C only when A asks for it). Each block has its own state, so
 * one that fails never takes the others with it (§ 5.2), and "Nova venda" depends on none of them.
 *
 * They are read again when the tab comes back (at most once every 5 min), when the page comes back from the browser's
 * history (a sale confirmed on `/sales` is then in the figures), at the next midnight of the store, taken from the
 * server's clock, and, as "Atualizar" does, when a sale or a stock movement kept on the device is accepted; when the month of the server is not the one asked for, the figures are read again for it (§ 5.1).
 * A 401 is the shell's to say ("Entrar de novo"): the blocks say nothing more, and the copies of the results go away.
 *
 * Without a connection nothing is read (§ 7): the page shows the device's copy, which every read that worked keeps
 * (only with the offline runtime, for a role that reads the results, and never once the session is ending). A read
 * with no answer asks the probe: when the Worker is not there either, it is the lack of a connection, not an error of
 * the block (§ 7.1); everything is read again when the connection comes back, keeping what is on the screen.
 */

/** A block's state: still reading, read, failed (and whether trying again can help) or not shown at all. */
export type Block<T> =
  | { data: T; status: "ready" }
  | { retryable: boolean; status: "error" }
  | { status: "hidden" }
  | { status: "loading" };

export interface HomeFigures {
  before: StoredPeriodSummary;
  month: StoredPeriodSummary;
  /** The store's today, from the server's clock of A. */
  today: string;
}

type BlockKey = "checklist" | "figures" | "goals" | "rhythm" | "stock";

/** The checklist of a store that never sold, or null when the store sold (or it is not known). */
export interface HomeChecklist {
  firstProductId: string | null;
  hasStock: boolean;
}

/**
 * `lowStock` is there only with the warning on and read; it and `unknownCost` may be kept from the read before.
 */
interface StockLines {
  lowStock?: BalancesPage | null | undefined;
  unknownCost: BalancesPage | null;
  withoutStock: BalancesPage;
}

export interface HomeState {
  checklist: Block<HomeChecklist | null>;
  /** The server refused this person the figures or the goals: the copy of the store is gone and never stands in. */
  copyRefused: boolean;
  figures: Block<HomeFigures>;
  goals: Block<GoalReadModel[]>;
  /** The light daily series of the map (`report.dailySales`), read once the figures said what today is. */
  rhythm: Block<DailySeries>;
  /** The server refused the session or waits for the legal acceptance: the shell says so, the blocks say nothing. */
  sessionRefused: boolean;
  /** S, C and Baixo together: the lines of the stock in "Precisa de ação". */
  stock: Block<StockLines>;
  /** The blocks still showing what was read before because "Atualizar" could not read them again. */
  unrefreshed: readonly BlockKey[];
}

const LOADING: HomeState = {
  checklist: { status: "loading" },
  copyRefused: false,
  figures: { status: "loading" },
  goals: { status: "loading" },
  rhythm: { status: "loading" },
  sessionRefused: false,
  stock: { status: "loading" },
  unrefreshed: [],
};

const PAGE = 100;

/** A refusal of the session, or the missing acceptance: never an error of a block (§ 5.2 (d)). */
function refusesSession(error: unknown): boolean {
  return (
    rpcErrorCode(error) === "UNAUTHORIZED" || isLegalAcceptanceRefusal(error)
  );
}

/** A read with no answer at all, and the probe does not find the Worker either: no connection (§ 7.1). */
async function noConnection(error: unknown): Promise<boolean> {
  return isNoAnswer(error) && !(await workerAnswers());
}

/** A refusal of the server that is about this person and this store (not the missing acceptance, said apart). */
function refusesCopy(error: unknown): boolean {
  return (
    rpcErrorCode(error) === "FORBIDDEN" && !isLegalAcceptanceRefusal(error)
  );
}

function withoutBlock(
  blocks: readonly BlockKey[],
  key: BlockKey
): readonly BlockKey[] {
  return blocks.includes(key)
    ? blocks.filter((block) => block !== key)
    : blocks;
}

/**
 * The state after a read that failed and left the block's old data on the screen. Only the person's own "Atualizar"
 * marks it as not updated (a read nobody asked for stays silent), and a refusal is not a failure to update.
 */
function afterKeptFailure(
  now: HomeState,
  key: BlockKey,
  error: unknown,
  asked: boolean
): HomeState {
  let { unrefreshed } = now;
  if (refusesCopy(error)) {
    unrefreshed = withoutBlock(unrefreshed, key);
  } else if (asked && !unrefreshed.includes(key)) {
    unrefreshed = [...unrefreshed, key];
  }
  return unrefreshed === now.unrefreshed ? now : { ...now, unrefreshed };
}

/** Keeps the copy only with the runtime on, for a role that reads the results, and never while the session ends. */
function keepCopy(
  readsReport: boolean,
  keep: (storage: ReturnType<typeof browserStorage>) => void
) {
  if (
    OFFLINE_RUNTIME_ENABLED &&
    readsReport &&
    !isSigningOut() &&
    !isSessionOver()
  ) {
    keep(browserStorage());
  }
}

/**
 * Keeps the series just read: in the page's memory, with the runtime off too (the daily cache, `rhythm-copy.ts`), and
 * on the device with it on; nothing once the store refused this person its results, the session ended or "Sair" began.
 */
function keepRhythm(
  organizationId: string,
  series: DailySeries,
  today: string,
  copyRefused: { current: boolean }
) {
  if (copyRefused.current || isSessionOver()) {
    return;
  }
  writeRhythmCopy(
    OFFLINE_RUNTIME_ENABLED ? browserStorage() : null,
    organizationId,
    series,
    today,
    {
      offlineRuntimeEnabled: OFFLINE_RUNTIME_ENABLED,
      signingOut: isSigningOut(),
    }
  );
}

/**
 * The series of the map read on the store's today (the daily cache): from the page's memory, or with the runtime on
 * from the device; nothing once the store refused this person its results.
 */
function rhythmOfToday(
  organizationId: string,
  period: { from: string; to: string },
  today: string,
  copyRefused: { current: boolean }
): DailySeries | null {
  return copyRefused.current
    ? null
    : todaysRhythmCopy(
        OFFLINE_RUNTIME_ENABLED ? browserStorage() : null,
        organizationId,
        period,
        today
      );
}

/** Trying again only helps when the server did not answer or was out; a refusal stays a refusal. */
function failed(error: unknown): { retryable: boolean; status: "error" } {
  const code = rpcErrorCode(error);
  return {
    retryable: code !== "FORBIDDEN" && code !== "BAD_REQUEST",
    status: "error",
  };
}

/** Whether the page still wants the answer of a read (its ticket is the newest): leaving it cancels the read. */
type IsCurrent = () => boolean;

async function readSummary(
  organizationId: string,
  isCurrent: IsCurrent,
  from: string,
  to: string,
  topProducts?: number
): Promise<StoredPeriodSummary> {
  const summary = await readWithRetry(
    (signal) =>
      orpcClient.report.periodSummary(
        {
          from,
          organizationId,
          to,
          ...(topProducts ? { topProducts } : {}),
        },
        { signal }
      ),
    { isCurrent }
  );
  if (!isPeriodSummary(summary) || summary.daily === undefined) {
    // not what the server sends (a captive portal page, a proxy): as if it had not answered
    throw new Error("period_summary_malformed");
  }
  return summary;
}

/**
 * The month (always read) and B: `reused`, the copy of the store's day (`previous-window-copy.ts`), or else read. Only
 * the month's answer proves the session and the capability, so a refusal there leaves nothing of B on the screen.
 */
async function readFigures(
  organizationId: string,
  isCurrent: IsCurrent,
  today: string,
  reused: StoredPeriodSummary | null
): Promise<Omit<HomeFigures, "today">> {
  const { before, month } = homePeriods(today);
  const [monthSummary, beforeSummary] = await Promise.all([
    readSummary(organizationId, isCurrent, month.from, month.to, TOP_PRODUCTS),
    reused ?? readSummary(organizationId, isCurrent, before.from, before.to),
  ]);
  return { before: beforeSummary, month: monthSummary };
}

interface FiguresOfTheDay {
  figures: Omit<HomeFigures, "today">;
  /** B came from the copy: it keeps the stamp of the read it came from, and is not written again. */
  reusedBefore: boolean;
  today: string;
}

/**
 * The figures asked for the device's `guess` of the store's today, then, when the server's answer says the day (or the
 * month) is another, for the server's: a B taken from the copy of the guessed day is not taken for another day (it is
 * read). `reusable` says which copy of B may stand in for a read of a day; `onAnswer` hears the first answer's clock.
 */
async function readFiguresOfTheDay(
  organizationId: string,
  isCurrent: IsCurrent,
  guess: string,
  timezone: string | null,
  reusable: (day: string) => StoredPeriodSummary | null,
  onAnswer: (generatedAt: string) => void
): Promise<FiguresOfTheDay> {
  let reused = reusable(guess);
  let figures = await readFigures(organizationId, isCurrent, guess, reused);
  onAnswer(figures.month.generatedAt);
  const today = storeToday(figures.month.generatedAt, timezone);
  if (today.slice(0, 7) !== guess.slice(0, 7)) {
    // the device's month is not the server's (a wrong clock, the turn of the month): read the server's
    reused = reusable(today);
    figures = await readFigures(organizationId, isCurrent, today, reused);
  } else if (reused !== null && reusable(today) === null) {
    // the device's day is not the server's: the copy of the guessed day is not of today, so B is read
    reused = null;
    const { before } = homePeriods(today);
    figures = {
      ...figures,
      before: await readSummary(
        organizationId,
        isCurrent,
        before.from,
        before.to
      ),
    };
  }
  return { figures, reusedBefore: reused !== null, today };
}

/** Keeps B in the page's memory; nothing once the store refused this person its results, the session ended or "Sair" began. */
function keepPreviousWindow(
  organizationId: string,
  summary: StoredPeriodSummary,
  copyRefused: { current: boolean }
) {
  if (!(copyRefused.current || isSessionOver() || isSigningOut())) {
    rememberPreviousWindow(organizationId, summary);
  }
}

/**
 * Tells the foot of the menu the steps the Início read (`when` the read is still the current one); never while the
 * session ends, which drops them.
 */
function tellFirstSteps(
  organizationId: string,
  facts: FirstStepsFacts | null,
  when: boolean
): void {
  if (when && !(isSessionOver() || isSigningOut())) {
    rememberFirstSteps(organizationId, facts);
  }
}

/** The wide list of the opening, when it is the whole catalog; null when it is not (the filtered reads stand in). */
type WideCatalog = readonly WideEntry[] | null;

/**
 * The one list that serves the checklist and the stock lines: every variant, up to 100 (§ 2.4). Null, with no read at
 * all, once this tab found the catalog past 100 variants; null too when this list has a next page, which the tab then
 * remembers, unless the session is ending.
 */
async function readWideCatalog(
  organizationId: string,
  isCurrent: IsCurrent
): Promise<WideCatalog> {
  if (knowsLargeCatalog(organizationId)) {
    return null;
  }
  const list = await readWithRetry(
    (signal) =>
      orpcClient.inventory.listBalances(
        { limit: WIDE_LIMIT, organizationId, productStatus: "all" },
        { signal }
      ),
    { isCurrent }
  );
  const whole = wholeCatalog(list);
  // a hint written after the session ended or the screen left would outlive what clears it
  if (whole === null && isCurrent() && !(isSessionOver() || isSigningOut())) {
    rememberLargeCatalog(organizationId);
  }
  return whole;
}

/**
 * Whether the store ever sold (V, cancelled sales included) and, when it did not, what it has: an active product (P)
 * and a variant with stock (E), taken from the wide list when it is the whole catalog. Null when the
 * store sold: then there is no checklist (AC-23), and the wide list is not waited for.
 */
async function readChecklist(
  organizationId: string,
  isCurrent: IsCurrent,
  catalog: Promise<WideCatalog> | null
): Promise<HomeChecklist | "sold" | null> {
  const sold = await readWithRetry(
    (signal) => orpcClient.sale.list({ limit: 1, organizationId }, { signal }),
    { isCurrent }
  );
  if (sold.sales.length > 0) {
    return "sold";
  }
  if (catalog === null) {
    return null;
  }
  const wide = await catalog;
  if (wide !== null) {
    return checklistOf(wide);
  }
  const [product] = (
    await readWithRetry(
      (signal) =>
        orpcClient.inventory.listBalances(
          { limit: 1, organizationId, productStatus: "active" },
          { signal }
        ),
      { isCurrent }
    )
  ).entries;
  if (product === undefined) {
    return { firstProductId: null, hasStock: false };
  }
  const stocked = await readWithRetry(
    (signal) =>
      orpcClient.inventory.listBalances(
        { limit: 1, organizationId, stock: "with_stock" },
        { signal }
      ),
    { isCurrent }
  );
  return {
    firstProductId: product.productId,
    hasStock: stocked.entries.length > 0,
  };
}

/** One try: a line that comes after the others is not worth the ~6 s of the retries. */
const NO_RETRY = () => false;

/** The line of "Baixo" as read (null: there is none to show), or why it could not be read. */
type LowStockRead = { page: BalancesPage | null } | { error: unknown };

/**
 * Baixo: the store's limit of the stock warning is asked once the wide list answered, so the opening never has more
 * reads in flight than it had (off or unread: no list is read); with the limit the count is taken from the whole
 * catalog when the wide list is that, or from the filtered list the Estoque shows. Only a refusal of the session is
 * thrown; a refused permission means there is no line, and any other failure is said apart, never a made-up number.
 */
async function readLowStock(
  organizationId: string,
  isCurrent: IsCurrent,
  catalog: Promise<WideCatalog>
): Promise<LowStockRead> {
  try {
    const wide = await catalog;
    const { lowStockThreshold } = await readWithRetry(
      (signal) => orpcClient.stockSettings.get({ organizationId }, { signal }),
      { isCurrent, mayRetry: NO_RETRY }
    );
    if (lowStockThreshold === null) {
      return { page: null };
    }
    if (wide !== null) {
      return { page: lowStockPage(wide, lowStockThreshold) };
    }
    const list = await readWithRetry(
      (signal) =>
        orpcClient.inventory.listBalances(
          {
            limit: PAGE,
            organizationId,
            productStatus: "active",
            stock: "low",
          },
          { signal }
        ),
      { isCurrent, mayRetry: NO_RETRY }
    );
    return {
      page: { count: list.entries.length, more: list.nextCursor !== null },
    };
  } catch (error) {
    if (refusesSession(error)) {
      throw error;
    }
    return refusesCopy(error) ? { page: null } : { error };
  }
}

/** The key exists only with a line to show: a store with the warning off reads exactly what it read before. */
function lowStockPart(page: BalancesPage | null): { lowStock?: BalancesPage } {
  return page === null ? {} : { lowStock: page };
}

/**
 * The stock as read; `unread` is there when the line of "Baixo", and only it, could not be read. `costUnsaid`: without
 * the figures, nothing read says whether there is a line of the cost.
 */
interface StockRead {
  costUnsaid: boolean;
  data: StockLines;
  unread: { error: unknown } | null;
}

function stockRead(
  data: StockLines,
  costUnsaid: boolean,
  low: LowStockRead
): StockRead {
  return "error" in low
    ? { costUnsaid, data, unread: low }
    : {
        costUnsaid,
        data: { ...data, ...lowStockPart(low.page) },
        unread: null,
      };
}

/** The lines of the stock on the screen that a later read may not be able to say again. */
interface ShownLines {
  lowStock: BalancesPage | null;
  unknownCost: BalancesPage | null;
}

const NO_LINES: ShownLines = { lowStock: null, unknownCost: null };

/** A count of zero draws no line: there would be nothing to keep. */
function drawn(page: BalancesPage | null | undefined): BalancesPage | null {
  return page?.count ? page : null;
}

/**
 * S, and C only when the month sold an item without a known cost (§ 2.4): derived from the wide list when it is the
 * whole catalog, read filtered (as before) when it is not. Baixo goes with them. `withUnknownCost` is null when the
 * figures could not be read.
 */
async function readStock(
  organizationId: string,
  isCurrent: IsCurrent,
  catalog: Promise<WideCatalog>,
  withUnknownCost: Promise<boolean | null>
): Promise<StockRead> {
  const lowStock = readLowStock(organizationId, isCurrent, catalog);
  // awaited below: a failure of S or C meanwhile is not an unhandled rejection
  lowStock.catch(() => undefined);
  const wide = await catalog;
  if (wide !== null) {
    const asked = await withUnknownCost;
    // the whole catalog with no variant without cost says there is no line, whatever the figures would say
    const costUnsaid = asked === null && unknownCostPage(wide).count > 0;
    return stockRead(stockOf(wide, asked === true), costUnsaid, await lowStock);
  }
  const page = (list: { entries: unknown[]; nextCursor: string | null }) => ({
    count: list.entries.length,
    more: list.nextCursor !== null,
  });
  const withoutStock = readWithRetry(
    (signal) =>
      orpcClient.inventory.listBalances(
        {
          limit: PAGE,
          organizationId,
          productStatus: "active",
          stock: "without_stock",
        },
        { signal }
      ),
    { isCurrent }
  );
  withoutStock.catch(() => undefined);
  const asked = await withUnknownCost;
  const unknownCost = asked
    ? await readWithRetry(
        (signal) =>
          orpcClient.inventory.listBalances(
            {
              cost: "unknown",
              limit: PAGE,
              organizationId,
              productStatus: "active",
            },
            { signal }
          ),
        { isCurrent }
      )
    : null;
  const data = {
    unknownCost: unknownCost && page(unknownCost),
    withoutStock: page(await withoutStock),
  };
  return stockRead(data, asked === null, await lowStock);
}

export function useHome(
  organizationId: string,
  role: string,
  timezone: string
) {
  const reads = useMemo(() => homeReads(role), [role]);
  const [state, setState] = useState<HomeState>(LOADING);
  // one ticket for the figures and what hangs on them (checklist, stock), one for the goals: a retry of one block
  // makes the answers of that block still on the way stale, never the other's
  const sequence = useRef({ goals: 0, numbers: 0 });
  // the tickets of the last "Atualizar": a newer read of a block makes the answer of that tap stale
  const tapped = useRef({ goals: 0, numbers: 0 });
  const lastReadAt = useRef(0);
  // the lines of the last read of the stock: one stays when what would say it again could not be read
  const shownLines = useRef(NO_LINES);
  // the server's clock minus the device's, from the last answer: the turn of the day follows the server
  const skew = useRef(0);
  const [midnightAt, setMidnightAt] = useState(0);
  // once the server refused the figures or the goals here, nothing of this page keeps a copy again
  const copyRefused = useRef(false);

  /**
   * Sets a block, if the answer is of the newest read; a refusal of the session goes to the shell instead. With `keep`,
   * a block already read stays: an error marks it as not updated, a `block` (nothing could be said) leaves it as it is.
   */
  const settle = useCallback(
    <K extends BlockKey>(
      ticket: number,
      key: K,
      outcome: { block: HomeState[K] } | { error: unknown },
      keep = false
    ) => {
      const group = key === "goals" ? "goals" : "numbers";
      if (ticket !== sequence.current[group]) {
        return;
      }
      // the copies go with the 401 in `orpc.ts` (`endSessionHere`); the missing acceptance keeps them
      if ("error" in outcome && refusesSession(outcome.error)) {
        setState((now) => ({ ...now, sessionRefused: true }));
        return;
      }
      if (
        "error" in outcome &&
        (key === "figures" || key === "goals" || key === "rhythm") &&
        refusesCopy(outcome.error)
      ) {
        // what the server refuses now, the device does not show from its copy (ADR 0056)
        copyRefused.current = true;
        clearOrganizationResultCopies(browserStorage(), organizationId);
        setState((now) => ({ ...now, copyRefused: true }));
      }
      const block = "block" in outcome ? outcome.block : failed(outcome.error);
      const asked = ticket === tapped.current[group];
      // a refresh that fails leaves the figures read before on the screen: they are still the last confirmed ones
      setState((now) => {
        if (!(keep && now[key].status === "ready")) {
          return {
            ...now,
            [key]: block,
            unrefreshed: withoutBlock(now.unrefreshed, key),
          };
        }
        return "error" in outcome
          ? afterKeptFailure(now, key, outcome.error, asked)
          : now;
      });
    },
    [organizationId]
  );

  const loadFigures = useCallback(
    async (
      ticket: number,
      keep: boolean,
      force: boolean
    ): Promise<HomeFigures | null> => {
      if (!reads.report) {
        settle(ticket, "figures", { block: { status: "hidden" } });
        return null;
      }
      if (!keep) {
        settle(ticket, "figures", { block: { status: "loading" } });
      }
      try {
        const guess = calendarDayInTimezone(
          new Date(Date.now() + skew.current),
          timezone
        );
        const isCurrent = () => ticket === sequence.current.numbers;
        // B comes from the copy of the store's day, unless the gesture asks for the server ("Atualizar", "Tentar
        // novamente") or the refusal of this store was already seen here
        const { figures, reusedBefore, today } = await readFiguresOfTheDay(
          organizationId,
          isCurrent,
          guess,
          timezone,
          (day) =>
            force || copyRefused.current
              ? null
              : reusablePreviousWindow(
                  OFFLINE_RUNTIME_ENABLED ? browserStorage() : null,
                  organizationId,
                  homePeriods(day).before,
                  day,
                  timezone
                ),
          (generatedAt) => {
            skew.current = Date.parse(generatedAt) - Date.now();
          }
        );
        const ready = { ...figures, today };
        if (ticket === sequence.current.numbers) {
          keepPreviousWindow(organizationId, ready.before, copyRefused);
          keepCopy(reads.report && !copyRefused.current, (storage) => {
            writePeriodSummaryCache(
              storage,
              organizationId,
              today.slice(0, 7),
              ready.month,
              {
                offlineRuntimeEnabled: OFFLINE_RUNTIME_ENABLED,
                signingOut: isSigningOut(),
              }
            );
            // a B taken from the copy is not written again: it keeps the stamp of the read it came from
            const clockSkewMs = Number.isFinite(skew.current)
              ? { clockSkewMs: skew.current }
              : {};
            const change: Partial<HomeCopy> = reusedBefore
              ? clockSkewMs
              : { before: ready.before, ...clockSkewMs };
            writeHomeCopy(storage, organizationId, change);
          });
          setMidnightAt(
            Date.now() +
              msUntilNextMidnight(Date.now() + skew.current, timezone)
          );
        }
        settle(ticket, "figures", { block: { data: ready, status: "ready" } });
        return ready;
      } catch (error) {
        // a read the page left behind (cancelled) says nothing; no connection: the page shows the copy (§ 7.4), and
        // the read is made again when the connection is back
        if (
          ticket === sequence.current.numbers &&
          !(await noConnection(error))
        ) {
          // a refused permission is an answer, not a failure to read: the line of the cost is not to be kept
          if (refusesCopy(error)) {
            shownLines.current = { ...shownLines.current, unknownCost: null };
          }
          settle(ticket, "figures", { error }, keep);
        }
        return null;
      }
    },
    [organizationId, reads.report, settle, timezone]
  );

  const loadChecklist = useCallback(
    async (
      ticket: number,
      figures: HomeFigures | null,
      catalog: Promise<WideCatalog> | null,
      keep: boolean
    ) => {
      const current = () => ticket === sequence.current.numbers;
      const unasked = figures === null || !reads.sales;
      if (unasked || !noSaleCounted(figures.month, figures.before)) {
        // the figures counted a sale: the foot of the menu drops its steps too
        tellFirstSteps(organizationId, null, !unasked && current());
        // figures that could not be read do not say the store sold: a refresh leaves the steps on the screen
        settle(
          ticket,
          "checklist",
          { block: { data: null, status: "ready" } },
          keep && figures === null
        );
        return;
      }
      try {
        const read = await readChecklist(organizationId, current, catalog);
        const data = read === "sold" ? null : read;
        tellFirstSteps(organizationId, data, current());
        settle(ticket, "checklist", { block: { data, status: "ready" } });
      } catch (error) {
        // not knowing whether the store sold: a refresh leaves the steps on the screen; with none read before, the
        // figures stand with their empty states
        settle(
          ticket,
          "checklist",
          refusesSession(error)
            ? { error }
            : { block: { data: null, status: "ready" } },
          keep
        );
      }
    },
    [organizationId, reads.sales, settle]
  );

  const loadGoals = useCallback(
    async (ticket: number, keep: boolean) => {
      if (!reads.goals) {
        settle(ticket, "goals", { block: { status: "hidden" } });
        return;
      }
      if (!keep) {
        settle(ticket, "goals", { block: { status: "loading" } });
      }
      try {
        // every status: reading settles the goals, and a goal that just settled leaves the active ones (§ 5.3)
        const { goals } = await readWithRetry(
          (signal) =>
            orpcClient.goal.list({ organizationId, status: "all" }, { signal }),
          { isCurrent: () => ticket === sequence.current.goals }
        );
        if (ticket === sequence.current.goals) {
          // the goal the card shows, as it shows it now, and when (§ 7.3)
          const at = new Date(Date.now() + skew.current);
          const today = calendarDayInTimezone(at, timezone);
          keepCopy(reads.report && !copyRefused.current, (storage) =>
            writeHomeCopy(storage, organizationId, {
              goal: {
                at: at.toISOString(),
                view: pickGoal(goals, today, timezone),
              },
            })
          );
        }
        settle(ticket, "goals", { block: { data: goals, status: "ready" } });
      } catch (error) {
        if (ticket === sequence.current.goals && !(await noConnection(error))) {
          settle(ticket, "goals", { error }, keep);
        }
      }
    },
    [organizationId, reads.goals, reads.report, settle, timezone]
  );

  /**
   * The stock that answered. A line on the screen stays when its own read failed (Baixo) or when the figures could not
   * say whether it exists (the cost); the rest of the block is the new one.
   */
  const settleStock = useCallback(
    async (ticket: number, { costUnsaid, data, unread }: StockRead) => {
      const next = costUnsaid
        ? { ...data, unknownCost: shownLines.current.unknownCost }
        : data;
      const line = unread && shownLines.current.lowStock;
      if (ticket === sequence.current.numbers) {
        shownLines.current = {
          lowStock: line || drawn(next.lowStock),
          unknownCost: drawn(next.unknownCost),
        };
      }
      if (!line) {
        settle(ticket, "stock", { block: { data: next, status: "ready" } });
        return;
      }
      // not updated only when the person asked; without a connection the page's own notices speak
      const asked =
        ticket === tapped.current.numbers &&
        !(await noConnection(unread.error));
      if (ticket === sequence.current.numbers) {
        const stock: HomeState["stock"] = {
          data: { ...next, lowStock: line },
          status: "ready",
        };
        setState((now) =>
          afterKeptFailure({ ...now, stock }, "stock", unread.error, asked)
        );
      }
    },
    [settle]
  );

  const loadStock = useCallback(
    async (
      ticket: number,
      figures: Promise<HomeFigures | null>,
      catalog: Promise<WideCatalog> | null,
      keep: boolean
    ) => {
      if (catalog === null) {
        settle(ticket, "stock", { block: { status: "hidden" } });
        return;
      }
      try {
        const answer = await readStock(
          organizationId,
          () => ticket === sequence.current.numbers,
          catalog,
          figures.then(
            (read) =>
              reads.unknownCost &&
              (read ? read.month.quality.itemLinesWithUnknownCost > 0 : null)
          )
        );
        await settleStock(ticket, answer);
      } catch (error) {
        if (
          ticket === sequence.current.numbers &&
          !(await noConnection(error))
        ) {
          if (!keep) {
            // the block in error takes the lines with it
            shownLines.current = NO_LINES;
          }
          settle(ticket, "stock", { error }, keep);
        }
      }
    },
    [organizationId, reads.unknownCost, settle, settleStock]
  );

  // the figures of the last read: "Tentar novamente" of the map reads the series of their today again
  const lastFigures = useRef<HomeFigures | null>(null);

  /**
   * The series of the map, from the first Sunday of the 26 weeks to the eve of the month (the month is the figures').
   * Without the figures it is not read: the map is drawn only beside them. The copy is written only after the answer,
   * with the guard asked then: a read still in flight when "Sair" starts writes nothing. A copy read on the store's
   * today is the series without asking again (one read a day per device, CPU-1e); only `force`, the gesture of
   * "Tentar novamente", reads past it. It is served only with `figures` read from the server in this load, which asks
   * the same capability as `dailySales` (`report:read`): a person who lost it gets the refusal there, and the refusal
   * clears the series first.
   */
  const loadRhythm = useCallback(
    async (
      ticket: number,
      figures: HomeFigures | null,
      keep: boolean,
      force = false
    ) => {
      if (!reads.report) {
        settle(ticket, "rhythm", { block: { status: "hidden" } });
        return;
      }
      if (figures === null) {
        return;
      }
      lastFigures.current = figures;
      const period = rhythmPeriod(figures.today);
      const kept = force
        ? null
        : rhythmOfToday(organizationId, period, figures.today, copyRefused);
      if (kept) {
        settle(ticket, "rhythm", { block: { data: kept, status: "ready" } });
        return;
      }
      if (!keep) {
        settle(ticket, "rhythm", { block: { status: "loading" } });
      }
      try {
        const series = await readWithRetry(
          (signal) =>
            orpcClient.report.dailySales(
              { organizationId, ...period },
              { signal }
            ),
          { isCurrent: () => ticket === sequence.current.numbers }
        );
        if (!isDailySeries(series, period)) {
          // not what the server sends (a captive portal page, a proxy): as if it had not answered
          throw new Error("daily_sales_malformed");
        }
        if (ticket === sequence.current.numbers) {
          keepRhythm(organizationId, series, figures.today, copyRefused);
        }
        settle(ticket, "rhythm", { block: { data: series, status: "ready" } });
      } catch (error) {
        if (
          ticket === sequence.current.numbers &&
          !(await noConnection(error))
        ) {
          settle(ticket, "rhythm", { error }, keep);
        }
      }
    },
    [organizationId, reads.report, settle]
  );

  /** The figures, then the checklist and the map that depend on them; the stock waits for them only to decide on C. */
  const loadNumbers = useCallback(
    (
      ticket: number,
      keep: boolean,
      force: boolean,
      catalog: Promise<WideCatalog> | null
    ) => {
      const figures = loadFigures(ticket, keep, force);
      const checklist = figures.then((read) =>
        loadChecklist(ticket, read, catalog, keep)
      );
      const rhythm = figures.then((read) => loadRhythm(ticket, read, keep));
      return { checklist, figures, rhythm };
    },
    [loadChecklist, loadFigures, loadRhythm]
  );

  /** The figures and what hangs on them (the checklist, and the stock, which waits for them only to decide on C). */
  const loadNumbersAndStock = useCallback(
    (keep: boolean, force: boolean) => {
      sequence.current.numbers += 1;
      const ticket = sequence.current.numbers;
      // one list for the checklist and the stock lines, read beside the figures and never in their way
      const catalog = reads.inventory
        ? readWideCatalog(
            organizationId,
            () => ticket === sequence.current.numbers
          )
        : null;
      catalog?.catch(() => undefined);
      const { checklist, figures, rhythm } = loadNumbers(
        ticket,
        keep,
        force,
        catalog
      );
      checklist.catch(() => undefined);
      rhythm.catch(() => undefined);
      loadStock(ticket, figures, catalog, keep).catch(() => undefined);
      return figures;
    },
    [loadNumbers, loadStock, organizationId, reads.inventory]
  );
  const loadGoalsAgain = useCallback(
    (keep: boolean) => {
      sequence.current.goals += 1;
      loadGoals(sequence.current.goals, keep).catch(() => undefined);
    },
    [loadGoals]
  );

  /**
   * Reads every block; `keep` leaves what is on screen while the new answer comes (a refresh, not an opening) and
   * `force` reads B from the server instead of taking the copy of the store's day. Returns the read of the figures
   * (null without a connection, when nothing is read).
   */
  const loadAll = useCallback(
    (keep: boolean, force = false) => {
      // an opening (of this store or another) has no line from before to keep
      if (!keep) {
        shownLines.current = NO_LINES;
      }
      // no read without a connection: the copy is on the screen, and the return of the connection reads
      if (!browserConnection.isOnline()) {
        return null;
      }
      lastReadAt.current = Date.now();
      // an opening (of this store or another) has nothing from before that could be out of date
      setState((now) => ({
        ...now,
        sessionRefused: false,
        unrefreshed: keep ? now.unrefreshed : [],
      }));
      const figures = loadNumbersAndStock(keep, force);
      loadGoalsAgain(keep);
      return figures;
    },
    [loadGoalsAgain, loadNumbersAndStock]
  );
  /** A refresh, unless the session already ended here: its notice is on the screen, and every read would be a 401. */
  const refresh = useCallback(() => {
    if (!isSessionOver()) {
      loadAll(true);
    }
  }, [loadAll]);

  const [reloading, setReloading] = useState(false);
  /**
   * "Atualizar": the figures, the goals, the checklist and the stock are read again, and B and the month both come
   * from the server, never from the copy. The map takes the series kept on the device for the store's today when there
   * is one; only its own "Tentar novamente" reads past it.
   */
  const reload = useCallback(() => {
    if (isSessionOver()) {
      return;
    }
    const read = loadAll(true, true);
    if (read) {
      tapped.current = { ...sequence.current };
      setReloading(true);
      read.finally(() => setReloading(false)).catch(() => undefined);
    }
  }, [loadAll]);

  // the connection is back: everything is read again, keeping on the screen what is there (the tab of the chart, the
  // scroll) until the answers come
  const online = useConnectionReturn(refresh);

  useEffect(() => {
    const tickets = sequence.current;
    loadAll(false);
    return () => {
      tickets.goals += 1;
      tickets.numbers += 1;
    };
  }, [loadAll]);

  // a kept command was accepted: what is on the screen, or on its way, may have been read before it
  const sent = useSyncExternalStore(
    subscribeSentFromQueue,
    sentFromQueueVersion,
    sentFromQueueVersion
  );
  const seenSent = useRef(sent);
  useEffect(() => {
    if (sent !== seenSent.current) {
      seenSent.current = sent;
      reload();
    }
  }, [reload, sent]);

  // the tab comes back, or the page comes back from the history of the browser (after a sale on /sales)
  useEffect(() => {
    const again = () => {
      if (
        document.visibilityState === "visible" &&
        shouldRefreshOnReturn(lastReadAt.current, Date.now())
      ) {
        refresh();
      }
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) {
        refresh();
      }
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    window.addEventListener("pageshow", restored);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
      window.removeEventListener("pageshow", restored);
    };
  }, [refresh]);

  // the next midnight of the store: the day (and, on the 1st, the month) of every block changes
  useEffect(() => {
    if (midnightAt === 0) {
      return;
    }
    const timer = window.setTimeout(
      refresh,
      Math.max(0, midnightAt - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [refresh, midnightAt]);

  // "Tentar novamente" of the figures reads the stock again too: the line of the unknown cost waits for them
  const retryFigures = useCallback(() => {
    loadNumbersAndStock(false, true).catch(() => undefined);
  }, [loadNumbersAndStock]);
  const retryGoals = useCallback(() => loadGoalsAgain(false), [loadGoalsAgain]);
  // "Tentar novamente" of the map: only its series, for the today of the figures on the screen
  const retryRhythm = useCallback(() => {
    loadRhythm(
      sequence.current.numbers,
      lastFigures.current,
      false,
      true
    ).catch(() => undefined);
  }, [loadRhythm]);
  /** The server's clock as the device estimates it from the last answer (the device's own before any). */
  const serverNow = useCallback(() => Date.now() + skew.current, []);
  return {
    online,
    reads,
    /** "Atualizar" left some block with what was read before; the next read of it that works clears this. */
    refreshFailed: state.unrefreshed.length > 0,
    reload,
    reloading,
    retryFigures,
    retryGoals,
    retryRhythm,
    serverNow,
    state,
  };
}
