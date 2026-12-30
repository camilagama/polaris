import type { GoalReadModel } from "@polaris/contracts";
import { MONTHLY_SERIES_ABOVE_DAYS } from "@polaris/domain/economics/period-series";
import PlusIcon from "lucide-react/dist/esm/icons/plus";
import {
  type FocusEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { describedByIds } from "@/lib/described-by";
import { useMediaQuery } from "@/lib/use-mobile";
import { cn } from "@/lib/utils";
import { BlockSkeleton } from "@/ui/block-skeleton";
import { Button } from "@/ui/button";
import { LinkButton } from "@/ui/link-button";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { RefreshButton } from "@/ui/refresh-button";
import { SlowReadNote } from "@/ui/slow-read-note";
import { StatusLine } from "@/ui/status-line";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { navigateInApp } from "../app-shell/address";
import { StaleCopyNotice } from "../app-shell/read-wait";
import { ScreenTitle } from "../app-shell/screen-title";
import {
  dayCount,
  HISTORY_PERIOD_STATE,
  type Period,
  type PeriodPreset,
} from "../dashboard/result-period";
import { useCurrentOrganization } from "../lib/current-organization";
import { browserStorage } from "../lib/current-organization-model";
import { calendarDayInTimezone } from "../lib/dates";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { copyShownText } from "../lib/read-wait-text";
import { REFRESH_FAILED_TEXT } from "../lib/refresh-failed-text";
import { RETRY_TEXT } from "../lib/retry-text";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { waitingChangesText } from "../lib/waiting-changes-text";
import { OFFLINE_RUNTIME_ENABLED } from "../offline/runtime/enabled";
import type { RuntimeSnapshot } from "../offline/runtime/offline-runtime";
import {
  useOfflineRuntime,
  useRuntimeSnapshot,
} from "../offline/runtime/runtime-context";
import { useSessionOver } from "../offline/runtime/session-ended";
import { waitingChanges } from "../offline/runtime/sync-status";
import { useLocalWorkspace } from "../offline/runtime/use-local-workspace";
import { ClosedStoreLine, ReopenedNotice } from "./closed-store-line";
import {
  AttentionBlock,
  AttentionNotes,
  attentionLinesOf,
} from "./home-attention";
import { ChartBlock, ChartBlockSkeleton } from "./home-chart";
import { type OfflineHome, offlineHome } from "./home-copy";
import {
  ChecklistBlock,
  RANKING_FOOTER,
  RankingSkeleton,
  TopProductsBlock,
} from "./home-figures";
import { GoalBlock, OfflineGoalBlock } from "./home-goal";
import {
  KpiCards,
  KpiCardsSkeleton,
  type MonthPart,
  NO_CONNECTION_NOTE,
  NoFiguresCards,
  type TodaySales,
} from "./home-kpi-cards";
import { LowerBlocks } from "./home-lower-blocks";
import {
  type AttentionLine,
  copyLine,
  type GoalProjection,
  type GoalView,
  goalProjection,
  homeDayLine,
  homeUpdatedLines,
  newSaleOfflineText,
  noCopyText,
  noSaleCounted,
  pickGoal,
} from "./home-model";
import {
  BlockError,
  HomeBlock,
  HomeRoleProvider,
  KeptHeight,
  type RetryFocus,
} from "./home-parts";
import {
  type HomeSelection,
  THIS_MONTH,
  TOP_PRODUCTS_MONTH_TITLE,
  topProductsTitle,
} from "./home-period";
import { HomePeriodNotes, HomePeriodPicker } from "./home-period-row";
import { RhythmBlock, type RhythmSource } from "./home-rhythm";
import {
  type FirstStepsMemory,
  useFirstStepsMemory,
} from "./use-first-steps-memory";
import { type HomeFigures, type HomeState, useHome } from "./use-home";
import { useHomePeriod } from "./use-home-period";

/**
 * The Início (`/`): "Nova venda" at once, at the top, depending on no read; then "Precisa de ação" (only when there is
 * something to do), Hoje, Mês, the chart, Mais vendidos, Meta and the map, in this order at 360 px, and in two columns
 * from 1024 px with Nova venda, Hoje and Mês above the fold (AC-4 emendado: with three lines of action the number of Hoje
 * and the title of Mês stay inside a 360 × 740 window). A store that never sold sees the checklist in place of the
 * figures (AC-22). Each block fails on its own (§ 5.2); the blocks under the cards wait together, as one skeleton, for
 * the first answer of the goals. Opening it writes only what its reads already imply (AC-23): the settling of a goal
 * that reached its target or whose period ended (`goal.list`, ADR 0055) and the launching of a recurring expense that
 * fell due (`report.periodSummary` and `goal.list`, ADR 0052).
 */

const REFRESHING_TEXT = "Atualizando…";

/**
 * "Atualizar" of the Início: reads every block again, past the copy of the day. While it reads, and without a
 * connection, the button is `aria-disabled` and ignores the click, so the focus stays on it (a native `disabled` would
 * drop it on the body) and the row of actions keeps its place when the connection comes back.
 */
function HomeRefresh({
  busy,
  className,
  offline,
  offlineReasonId,
  onClick,
}: {
  busy: boolean;
  className?: string;
  offline: boolean;
  /** The line that already says "Sem conexão.": read as the reason while the button is off for lack of a connection. */
  offlineReasonId: string | undefined;
  onClick: () => void;
}) {
  const off = busy || offline;
  return (
    <RefreshButton
      aria-describedby={busy ? undefined : offlineReasonId}
      aria-disabled={off || undefined}
      busy={busy}
      className={className}
      onClick={off ? undefined : onClick}
    />
  );
}

/**
 * "Nova venda". What it can do without a connection (AC-30) is said in a line of its own under the row of actions
 * (`HomeHeader`), not inside this box: a long sentence here would widen the box and push "Atualizar" and the eye to
 * the left when the connection goes or comes back.
 */
function NewSale({ describedBy }: { describedBy: string | undefined }) {
  return (
    <LinkButton
      aria-describedby={describedBy}
      className="grow min-[47.5rem]:h-ctl-md min-[47.5rem]:w-auto min-[47.5rem]:grow-0"
      href="/sales"
      size="xl"
    >
      <PlusIcon aria-hidden="true" data-icon="inline-start" />
      Nova venda
    </LinkButton>
  );
}

interface Blocks {
  chart: React.ReactNode;
  main: React.ReactNode;
  /**
   * The main block is a skeleton whose final shape is not known yet (the cards, or the checklist of a store that never
   * sold): what comes after it waits, so it appears once in its place instead of being pushed when the shape is known.
   */
  pending?: true;
  ranking: React.ReactNode;
  rhythm: React.ReactNode;
}

/** The map's series and its "Tentar novamente". */
interface Rhythm {
  focus?: RetryFocus | undefined;
  onRetry: () => void;
  source: RhythmSource;
}

/**
 * The period the person chose on the Início, when it is not "Este mês": what the cards of the month, Vendas por dia and
 * Mais vendidos show in its place (the figures of the month stay for Hoje, the goal and the map).
 */
interface ChosenView {
  /** The store's day now, which names the shortcut in the address of the Resultado: the figures may be of a copy read on another day. */
  addressDay: string;
  month: MonthPart;
  /** The line beside the picker about what is on screen (a copy of the device). */
  note: React.ReactNode;
  period: Period;
  rankingTitle: string;
  summary: StoredPeriodSummary | null;
  today: string;
}

interface NoteParts {
  /** The changes on the device that a period read from its copy leaves out, or null. */
  leftOut: string | null;
  retry: boolean;
  text: string;
}

/** What the line beside the picker says, and whether it carries "Tentar novamente"; null when there is nothing to say. */
function periodNoteParts(
  picked: ReturnType<typeof useHomePeriod>,
  timezone: string,
  now: number,
  online: boolean,
  waiting: string | null
): NoteParts | null {
  const { state } = picked;
  let leftOut: string | null = null;
  let text: string | null = null;
  if (state.error && !state.isLoading) {
    text = state.error;
  } else if (state.source === "cache" && picked.source) {
    leftOut = waiting;
    text = copyShownText(
      picked.source.summary.generatedAt,
      timezone,
      new Date(now)
    );
  }
  if (text === null) {
    return null;
  }
  return {
    leftOut,
    retry: state.error ? !state.isLoading : online && state.serverFailed,
    text,
  };
}

/** The "Tentar novamente" of the error of a period that has no figures to show. */
function periodBlockRetry(picked: ReturnType<typeof useHomePeriod>): boolean {
  return (
    picked.chosen &&
    !picked.source &&
    Boolean(picked.state.error) &&
    !picked.state.isLoading
  );
}

/**
 * The line beside the picker about the figures on screen: that a refresh failed (the figures are the last read) or that
 * they are the device's copy, with "Tentar novamente" when there is a connection and the server is what failed; under
 * it, the changes on the device that the copy of the period leaves out.
 */
function periodNote(
  parts: NoteParts | null,
  onRetry: () => void,
  focus: RetryFocus
): React.ReactNode {
  if (parts === null) {
    return null;
  }
  return (
    <>
      <p className={cn("flex flex-wrap items-center gap-x-2", SUPPORT_CLASS)}>
        {parts.text}
        {parts.retry ? (
          <Button
            onBlur={focus.onBlur}
            onClick={onRetry}
            onFocus={focus.onFocus}
            size="sm"
            type="button"
            variant="ghost"
          >
            {RETRY_TEXT}
          </Button>
        ) : null}
      </p>
      {parts.leftOut ? (
        // the row above is a flex one, which the right alignment of the container does not move
        <p className={cn("text-pretty text-left", SUPPORT_CLASS)} role="status">
          {parts.leftOut}
        </p>
      ) : null}
    </>
  );
}

/** The chosen period as the blocks draw it: the cards' part, the ranking's title, the summary and the line about it. */
function chosenView(
  picked: ReturnType<typeof useHomePeriod>,
  selection: HomeSelection,
  note: NoteParts | null,
  focus: { block: RetryFocus; note: RetryFocus },
  addressDay: string
): ChosenView | null {
  if (!picked.chosen) {
    return null;
  }
  const base = {
    addressDay,
    period: picked.period,
    rankingTitle: topProductsTitle(selection, picked.period),
    today: picked.today,
  };
  if (picked.source) {
    const { summary } = picked.source;
    return {
      ...base,
      month: { kind: "period", source: picked.source },
      note: periodNote(note, picked.refresh, focus.note),
      summary,
    };
  }
  if (picked.state.error) {
    return {
      ...base,
      month: {
        error: (
          <BlockError
            message={picked.state.error}
            onBlur={focus.block.onBlur}
            onFocus={focus.block.onFocus}
            onRetry={picked.state.isLoading ? null : picked.refresh}
          />
        ),
        kind: "error",
      },
      note: null,
      summary: null,
    };
  }
  return { ...base, month: { kind: "loading" }, note: null, summary: null };
}

/**
 * Whether the period chosen has figures to apply to: "yes" where the cards are drawn (from the server or from the
 * copy), "loading" while they are read, "no" for a device with no copy (the picker stays in its place, off, so the page
 * does not move when that changes), and "hidden" where there are no cards to apply it to: the error of the numbers, the
 * checklist of a store that never sold, and whoever cannot read the results.
 */
type Applies = "hidden" | "loading" | "no" | "yes";

function periodApplies({
  failed,
  readsReport,
  state,
  view,
}: {
  failed: OfflineHome | null;
  readsReport: boolean;
  state: HomeState;
  view: OfflineHome | null;
}): Applies {
  if (!readsReport || state.sessionRefused) {
    return "hidden";
  }
  if (view) {
    return view.figures ? "yes" : "no";
  }
  if (failed?.figures) {
    return "yes";
  }
  const { checklist, figures } = state;
  if (figures.status === "loading" || figuresPending(state)) {
    return "loading";
  }
  const stores = checklist.status === "ready" && checklist.data;
  return figures.status === "ready" && !stores ? "yes" : "hidden";
}

/** The selection of the period, its read, and what the blocks draw from it. */
function useChosenPeriod({
  applies,
  now,
  online,
  organizationId,
  reload,
  timezone,
  today,
  waiting,
}: {
  applies: Applies;
  now: number;
  online: boolean;
  organizationId: string;
  /** "Atualizar" of the page's own reads. */
  reload: () => void;
  timezone: string;
  today: string;
  /** For the line of a period read from its own copy; null where the page already says it. */
  waiting: string | null;
}) {
  const [selection, setSelection] = useState<HomeSelection>(THIS_MONTH);
  const handlePreset = useCallback((preset: PeriodPreset) => {
    setSelection({ custom: null, preset });
  }, []);
  const handleCustom = useCallback((custom: Period) => {
    setSelection({ custom, preset: "custom" });
  }, []);
  const picked = useHomePeriod({
    enabled: applies === "yes",
    organizationId,
    selection,
    timezone,
    today,
  });
  const note =
    picked.chosen && picked.source
      ? periodNoteParts(picked, timezone, now, online, waiting)
      : null;
  const noteFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    note?.retry === true
  );
  const blockFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    periodBlockRetry(picked)
  );
  const chosen = chosenView(
    picked,
    selection,
    note,
    { block: blockFocus, note: noteFocus },
    calendarDayInTimezone(new Date(now), timezone)
  );
  const noteTitle = noteFocus.title;
  const blockTitle = blockFocus.title;
  const titleRef = useCallback(
    (node: HTMLHeadingElement | null) => {
      noteTitle.current = node;
      blockTitle.current = node;
    },
    [blockTitle, noteTitle]
  );
  // while the period is read again its last answer stands, so the page's notice does not come and go with each try
  const periodFailed = useRef(false);
  if (!picked.state.isLoading) {
    periodFailed.current = note !== null || Boolean(picked.state.error);
  }
  const { chosen: reading, refresh } = picked;
  // "Atualizar" reads the period chosen again too, when there is one
  const reloadAll = useCallback(() => {
    reload();
    if (reading) {
      refresh();
    }
  }, [reading, refresh, reload]);
  const period =
    applies === "hidden"
      ? null
      : {
          notes: (
            <HomePeriodNotes
              disabled={applies !== "yes"}
              note={chosen?.note ?? null}
              offline={!online}
            />
          ),
          picker: (
            <HomePeriodPicker
              disabled={applies !== "yes"}
              offline={!online}
              onCustom={handleCustom}
              onPreset={handlePreset}
              period={picked.period}
              selection={selection}
              today={today}
            />
          ),
        };
  const saysFailed = picked.chosen && periodFailed.current;
  return { chosen, period, reloadAll, saysFailed, titleRef };
}

/** Mais vendidos of the period shown: a skeleton while the period is read, and the same box with a sentence when no product is left (none sold, or all returned). */
function rankingBlock(
  top: StoredPeriodSummary["topProducts"],
  chosen: ChosenView | null,
  salesCount: number
): React.ReactNode {
  if (chosen?.month.kind === "loading") {
    return <RankingSkeleton />;
  }
  // a copy kept before the ranking was read has none to say: the block is left out, never drawn as an empty period
  if (top === undefined) {
    return null;
  }
  return (
    <TopProductsBlock
      products={top}
      salesCount={salesCount}
      title={chosen?.rankingTitle ?? TOP_PRODUCTS_MONTH_TITLE}
    />
  );
}

/** The KPI cards, the ranking and the chart of figures that were read (from the server or from the copy). */
function readBlocks(
  figures: HomeFigures,
  chosen: ChosenView | null,
  rhythm: Rhythm,
  {
    copyDay,
    todayShown = true,
    todaySales,
  }: {
    /** The store's day now (`serverNow`), given over a copy of the device: the copy's own day may be of a month already over. */
    copyDay?: string;
    todayShown?: boolean;
    todaySales?: TodaySales;
  }
): Blocks {
  const addressDay = chosen?.addressDay ?? copyDay;
  const shown = chosen ? chosen.summary : figures.month;
  // a period that sold nothing has no ranking to read: the block says so, as the chart does
  const top =
    shown?.topProducts ?? (shown?.quality.salesCount === 0 ? [] : undefined);
  // a copy kept before the daily series existed: the totals stand, nothing of the series is drawn (ADR 0056, D2)
  const series =
    figures.month.daily !== undefined && figures.before.daily !== undefined;
  const chartToday = chosen ? chosen.today : figures.today;
  let chart: React.ReactNode = null;
  if (chosen?.month.kind === "loading") {
    chart = (
      <ChartBlockSkeleton
        grouped={dayCount(chosen.period) > MONTHLY_SERIES_ABOVE_DAYS}
      />
    );
  } else if (shown?.daily !== undefined && (chosen !== null || series)) {
    chart = (
      <ChartBlock addressDay={addressDay} summary={shown} today={chartToday} />
    );
  }
  return {
    chart,
    main: (
      <KpiCards
        addressDay={addressDay}
        figures={figures}
        month={chosen?.month ?? { kind: "figures" }}
        todaySales={todaySales}
        todayShown={todayShown && series}
      />
    ),
    ranking: rankingBlock(top, chosen, shown?.quality.salesCount ?? 0),
    // the days of the month are the figures': a copy without the series of the month draws no map either
    rhythm:
      figures.month.daily === undefined ? null : (
        <RhythmBlock
          figures={figures}
          onRetry={rhythm.onRetry}
          retryFocus={rhythm.focus}
          source={rhythm.source}
        />
      ),
  };
}

const STEPS_SKELETON_HEIGHT =
  "min-h-59 max-sm:min-h-73 md:min-h-62 lg:min-h-98 lg:touch:min-h-99";

/**
 * The cards are still to come: the figures, or what hangs on them. The checklist is read only when the figures counted
 * no sale (with a sale counted the cards come at once), and the stock's read waits for the figures.
 */
function figuresPending({ checklist, figures, stock }: HomeState): boolean {
  if (figures.status === "loading") {
    return true;
  }
  if (figures.status !== "ready") {
    return false;
  }
  const sold = !noSaleCounted(figures.data.month, figures.data.before);
  return (
    (checklist.status === "loading" && !sold) || stock.status === "loading"
  );
}

/** Where the figures are: the skeletons, the error, the checklist, or Hoje and Mês. Returns the chart and the ranking too. */
function figureBlocks(
  state: HomeState,
  onRetry: () => void,
  chosen: ChosenView | null,
  onRetryRhythm: () => void,
  firstSteps: FirstStepsMemory,
  focus: Pick<HomeRetryFocus, "figures" | "rhythm">,
  todaySales: TodaySales
): Blocks {
  const { checklist, figures } = state;
  if (figures.status === "hidden") {
    return NO_BLOCKS;
  }
  if (figures.status === "error") {
    return {
      chart: null,
      main: (
        <BlockError
          message="Não foi possível carregar os números da loja."
          onBlur={focus.figures.onBlur}
          onFocus={focus.figures.onFocus}
          onRetry={figures.retryable ? onRetry : null}
        />
      ),
      ranking: null,
      rhythm: null,
    };
  }
  // the stock's read waits for the figures, and "Precisa de ação" sits above the cards: they come in together
  if (figures.status === "loading" || figuresPending(state)) {
    // before the figures only this tab's memory knows whether the checklist comes; after them, it does
    const steps =
      figures.status === "ready"
        ? firstSteps !== "sold"
        : firstSteps === "steps";
    return {
      ...NO_BLOCKS,
      main: steps ? (
        <BlockSkeleton
          className={cn(STEPS_SKELETON_HEIGHT, "lg:col-span-2")}
          label="Carregando os primeiros passos…"
          lines={3}
        />
      ) : (
        <div role="status">
          <span className="sr-only">Carregando os números…</span>
          <KpiCardsSkeleton />
        </div>
      ),
      pending: true,
    };
  }
  if (checklist.status === "ready" && checklist.data) {
    return {
      ...NO_BLOCKS,
      main: <ChecklistBlock checklist={checklist.data} />,
    };
  }
  return readBlocks(
    figures.data,
    chosen,
    { focus: focus.rhythm, onRetry: onRetryRhythm, source: state.rhythm },
    { todaySales }
  );
}

const NO_BLOCKS: Blocks = {
  chart: null,
  main: null,
  ranking: null,
  rhythm: null,
};

/**
 * Every try of the figures failed with a connection, and the device has the copy (paliativo dos 1102): the copy's
 * figures, under the notice that they could not be updated now, with what they show, the changes still on the device
 * that they leave out and "Tentar novamente".
 */
function staleCopyBlocks(
  failed: OfflineHome & { figures: NonNullable<OfflineHome["figures"]> },
  chosen: ChosenView | null,
  retry: { figures: () => void; focus: RetryFocus; rhythm: () => void },
  timezone: string | null,
  now: Date,
  waiting: string | null
): { blocks: Blocks; updated: string } {
  const { figures } = failed;
  const blocks = readBlocks(
    figures,
    chosen,
    { onRetry: retry.rhythm, source: { data: failed.rhythm, status: "copy" } },
    {
      copyDay: calendarDayInTimezone(now, timezone),
      todayShown: figures.todayShown,
    }
  );
  return {
    blocks: {
      ...blocks,
      main: (
        <div className="grid gap-4">
          <StaleCopyNotice
            onBlur={retry.focus.onBlur}
            onFocus={retry.focus.onFocus}
            onRetry={retry.figures}
            shown={copyShownText(figures.confirmedAt, timezone, now)}
          >
            {waiting ? <p>{waiting}</p> : null}
          </StaleCopyNotice>
          {blocks.main}
        </div>
      ),
    },
    updated: copyLine(figures.confirmedAt, timezone, figures.stale),
  };
}

/** The figures' blocks and the line under the title: the server's, or without a connection the copy's (§ 7.4). */
function pageBlocks({
  canSellOffline,
  chosen,
  failed,
  firstSteps,
  now,
  offline,
  readsReport,
  retryFigures,
  retryFocus,
  retryRhythm,
  state,
  timezone,
  today,
  todaySales,
  waiting,
}: {
  canSellOffline: boolean;
  chosen: ChosenView | null;
  /** The copy, when every try of the figures failed with a connection (null when there is none). */
  failed: OfflineHome | null;
  firstSteps: FirstStepsMemory;
  now: Date;
  offline: OfflineHome | null;
  readsReport: boolean;
  retryFigures: () => void;
  retryFocus: HomeRetryFocus;
  retryRhythm: () => void;
  state: HomeState;
  timezone: string | null;
  today: string;
  /** Only the server's figures lead to the Histórico: the copy's blocks do not take it. */
  todaySales: TodaySales;
  /** The sentence about the changes on the device that the copy's figures leave out, or null with none. */
  waiting: string | null;
}): {
  blocks: Blocks;
  note?: React.ReactNode;
  oneLine: boolean;
  updated: React.ReactNode;
} {
  if (offline === null) {
    if (failed?.figures) {
      return {
        ...staleCopyBlocks(
          { ...failed, figures: failed.figures },
          chosen,
          {
            figures: retryFigures,
            focus: retryFocus.figures,
            rhythm: retryRhythm,
          },
          timezone,
          now,
          waiting
        ),
        oneLine: !failed.figures.stale,
      };
    }
    return {
      blocks: figureBlocks(
        state,
        retryFigures,
        chosen,
        retryRhythm,
        firstSteps,
        retryFocus,
        todaySales
      ),
      oneLine: true,
      updated: figuresLine(state, timezone, today),
    };
  }
  if (!readsReport) {
    return { blocks: NO_BLOCKS, oneLine: true, updated: null };
  }
  if (offline.figures === null) {
    return {
      blocks: {
        ...NO_BLOCKS,
        // the chart's place stays, with its name: the goal beside it does not change columns
        chart: (
          <HomeBlock
            footer={{
              capability: "report:read",
              href: "/dashboard",
              label: "Ver o resultado",
              link: false,
            }}
            id="home-chart"
            title="Vendas por dia"
          >
            <StatusLine>{NO_CONNECTION_NOTE}</StatusLine>
          </HomeBlock>
        ),
        // the ranking's place stays too, with its name, so the blocks under the chart do not climb
        ranking: (
          <HomeBlock
            footer={{ ...RANKING_FOOTER, link: false }}
            id="home-top"
            title={chosen?.rankingTitle ?? TOP_PRODUCTS_MONTH_TITLE}
          >
            <StatusLine>{NO_CONNECTION_NOTE}</StatusLine>
          </HomeBlock>
        ),
        main: <NoFiguresCards today={today} />,
      },
      oneLine: false,
      updated: noCopyText(canSellOffline),
    };
  }
  return {
    blocks: readBlocks(
      offline.figures,
      chosen,
      {
        onRetry: retryRhythm,
        source: { data: offline.rhythm, status: "copy" },
      },
      {
        copyDay: calendarDayInTimezone(now, timezone),
        todayShown: offline.figures.todayShown,
      }
    ),
    note: waiting ? (
      <p className={cn("text-pretty", SUPPORT_CLASS)} role="status">
        {waiting}
      </p>
    ) : null,
    oneLine: !offline.figures.stale,
    updated: copyLine(
      offline.figures.confirmedAt,
      timezone,
      offline.figures.stale
    ),
  };
}

/** The Histórico on the store's day, with no situation: its footer then says the net sales of the period, as the card does. */
function openSalesOfDay(day: string) {
  navigateInApp("/sales/history", {
    [HISTORY_PERIOD_STATE]: { from: day, to: day },
  });
}

/** The changes on the device that the copy's figures leave out, counted as the Resultado and the chip on top count them. */
function leftOutText(snapshot: RuntimeSnapshot | null): string | null {
  return waitingChangesText(
    snapshot ? waitingChanges(snapshot) : 0,
    "nestes números"
  );
}

/** Nothing for the line of the period when the whole page is the device's copy: it says it over the cards or in the notice. */
function periodLeftOut(
  waiting: string | null,
  view: OfflineHome | null,
  failed: OfflineHome | null
): string | null {
  return view || failed ? null : waiting;
}

/** Narrower than 640 px (`sm`): the short writing of the line under the title, which fits one line at 320 px; from 640 px the long one fits. */
const SMALL_QUERY = "not all and (min-width: 40rem)";

/** The time of the server's read, written long from 640 px and short under it. */
function UpdatedLine({
  lines,
}: {
  lines: NonNullable<ReturnType<typeof homeUpdatedLines>>;
}) {
  const small = useMediaQuery(SMALL_QUERY);
  return <>{small ? lines.short : lines.long}</>;
}

/**
 * The line under the title with a connection: when the figures were read; after ~3 s of reading, that it takes long;
 * and when the read failed, the day alone, which needs no read (so the line keeps the place it has with the figures).
 */
function figuresLine(
  state: HomeState,
  timezone: string | null,
  today: string
): React.ReactNode {
  if (state.figures.status === "ready") {
    const lines = homeUpdatedLines(
      state.figures.data.month.generatedAt,
      timezone
    );
    return lines ? <UpdatedLine lines={lines} /> : null;
  }
  if (state.figures.status === "error") {
    return homeDayLine(today);
  }
  return state.figures.status === "loading" ? (
    <SlowReadNote announce={false} />
  ) : null;
}

/**
 * The title with the period, "Atualizar" and "Nova venda" (in that order, which is also the order of the focus) and the
 * line that says what the sale can do without a connection: the part of the page that depends on no read (and on no
 * connection). From 760 px the actions are at the end of the line of the title; below it they are one row under it, as
 * wide as the page, and "Atualizar" is an icon in the corner of the title (v7 § 3).
 */
function HomeHeader({
  explained,
  offlineText,
  oneLine,
  period,
  refresh,
  titleRef,
  updated,
}: {
  /** The line under the title says why there are no figures (and no sales, when the device cannot keep one): "Nova venda" points to it. */
  explained: boolean;
  offlineText: string | null;
  /** What the line says is always one line on a phone (the day, the time of the read, "Carregando…"): it keeps one line of room, not two. */
  oneLine: boolean;
  period: { notes: React.ReactNode; picker: React.ReactNode } | null;
  /** The gesture "Atualizar", or null when the session is refused; `offline` keeps it in place, switched off. */
  refresh: { busy: boolean; offline: boolean; onClick: () => void } | null;
  /** Where the focus goes when a "Tentar novamente" of a block leaves the page with it. */
  titleRef: React.Ref<HTMLHeadingElement>;
  updated: React.ReactNode;
}) {
  let offlineReasonId: string | undefined;
  if (explained) {
    offlineReasonId = "home-updated";
  } else if (offlineText) {
    offlineReasonId = "home-new-sale-offline";
  }
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 min-[47.5rem]:grid min-[47.5rem]:grid-cols-[auto_minmax(0,1fr)] min-[47.5rem]:items-center min-[47.5rem]:gap-x-3 min-[47.5rem]:gap-y-1">
      <div className="flex min-w-0 flex-1 items-start justify-between gap-3 min-[47.5rem]:contents">
        <div className="grid min-w-0 gap-1 min-[47.5rem]:contents">
          <ScreenTitle
            className="min-[47.5rem]:col-start-1 min-[47.5rem]:row-start-1"
            ref={titleRef}
            tabIndex={-1}
          >
            Início
          </ScreenTitle>
          {/* on a phone the line keeps one line of room when what it says is one line (the short day and hour, the day alone, "Carregando…"), and two when it may be two (the copy's "Confirmado em … · pode estar desatualizado", "Sem conexão…"): the actions row below sits 16 px under the first (the header's `gap-y-4`) and, with `-mt-2`, 24 px under a one-line phrase that has two lines of room and 8 px under a two-line one */}
          <p
            className={cn(
              "text-pretty",
              SUPPORT_CLASS,
              "leading-4 md:min-h-5 md:leading-(--text-support--line-height) min-[47.5rem]:col-span-2 min-[47.5rem]:row-start-2",
              oneLine ? "min-h-4" : "min-h-8"
            )}
            id="home-updated"
            role="status"
          >
            {updated}
          </p>
        </div>
        <div className="flex items-start gap-2 min-[47.5rem]:hidden">
          {refresh ? (
            <HomeRefresh
              busy={refresh.busy}
              offline={refresh.offline}
              offlineReasonId={offlineReasonId}
              onClick={refresh.onClick}
            />
          ) : null}
        </div>
      </div>
      <div
        className={cn(
          "flex w-full flex-wrap items-start gap-2 min-[47.5rem]:col-start-2 min-[47.5rem]:row-start-1 min-[47.5rem]:mt-0 min-[47.5rem]:w-auto min-[47.5rem]:items-center min-[47.5rem]:justify-end",
          !oneLine && "-mt-2"
        )}
      >
        {period?.picker}
        {refresh ? (
          <HomeRefresh
            busy={refresh.busy}
            className="hidden min-[47.5rem]:inline-flex"
            offline={refresh.offline}
            offlineReasonId={offlineReasonId}
            onClick={refresh.onClick}
          />
        ) : null}
        <NewSale
          describedBy={describedByIds(
            explained ? "home-updated" : null,
            offlineText ? "home-new-sale-offline" : null
          )}
        />
      </div>
      {offlineText ? (
        <p
          // sibling of the row of actions in a flex-wrap header with `gap-y-4`: the negative margin leaves 6 px between them
          className={cn(
            "-mt-2.5 w-full",
            SUPPORT_CLASS,
            "sm:text-right min-[47.5rem]:col-span-2 min-[47.5rem]:mt-0.5"
          )}
          id="home-new-sale-offline"
        >
          {offlineText}
        </p>
      ) : null}
      {period?.notes}
    </header>
  );
}

/**
 * What is said without a connection: under "Nova venda" what it can do then (AC-30); without a copy either, the line
 * under the title says it once for the figures and the sale (`explained`), and nothing more goes under "Nova venda"
 * unless this device can keep a sale.
 */
function offlineLines(
  offline: OfflineHome | null,
  readsReport: boolean,
  canSellOffline: boolean
): { explained: boolean; offlineText: string | null } {
  if (offline === null) {
    return { explained: false, offlineText: null };
  }
  const explained = readsReport && offline.figures === null;
  return {
    explained,
    offlineText: newSaleOfflineText(canSellOffline, explained),
  };
}

/**
 * "Atualizar" stays in its place without a connection, switched off; only a refused session takes it away.
 * `refreshing` is true while the button's own read runs.
 */
function refreshGesture(
  online: boolean,
  sessionRefused: boolean,
  reloading: boolean,
  reload: () => void
): {
  refresh: { busy: boolean; offline: boolean; onClick: () => void } | null;
  refreshing: boolean;
} {
  return {
    refresh: sessionRefused
      ? null
      : { busy: online && reloading, offline: !online, onClick: reload },
    refreshing: online && !sessionRefused && reloading,
  };
}

/**
 * Whether the copy may stand in for the server (§ 7.2): the runtime on, a role that reads the results, the user's own
 * lease in force (the runtime is ready only then) and no refusal of the session, here or by the runtime.
 */
function useCopyAllowed(
  organizationId: string,
  readsReport: boolean,
  refused: boolean
): boolean {
  const runtime = useOfflineRuntime();
  const snapshot = useRuntimeSnapshot();
  const sessionOver = useSessionOver();
  return (
    OFFLINE_RUNTIME_ENABLED &&
    readsReport &&
    snapshot?.phase === "ready" &&
    !snapshot.sessionRefused &&
    !refused &&
    !sessionOver &&
    // the lease of this user, for this store, in force right now (`context()` checks its end even with a late timer)
    runtime?.context()?.organizationId === organizationId
  );
}

/** The clock of the page without a connection: once a minute, so the day of the store and the copy's age move on. */
function useOfflineClock(online: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (online) {
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [online]);
  return now;
}

/**
 * What the page shows without a connection (the copy, § 7.4), and, once the connection is back, the copy still on the
 * screen until the new read is whole: no skeletons and no jump of the page.
 */
function useOfflineView({
  figuresFailed,
  cardsPending,
  online,
  organizationId,
  readsReport,
  refused,
  timezone,
}: {
  /** Every try of the figures failed, and trying again may help (not a refusal). */
  figuresFailed: boolean;
  cardsPending: boolean;
  online: boolean;
  organizationId: string;
  readsReport: boolean;
  refused: boolean;
  timezone: string | null;
}): {
  failed: OfflineHome | null;
  offline: OfflineHome | null;
  view: OfflineHome | null;
} {
  const copyAllowed = useCopyAllowed(organizationId, readsReport, refused);
  const clock = useOfflineClock(online);
  const offline = useMemo(
    () =>
      online
        ? null
        : offlineHome(
            browserStorage(),
            organizationId,
            timezone,
            // the device's clock (the copy's skew makes it the store's); the state of the clock may be of before the
            // connection went: never earlier than now
            Math.max(clock, Date.now()),
            copyAllowed
          ),
    [clock, copyAllowed, online, organizationId, timezone]
  );
  // the connection is back: the copy stays on the screen until the new read is whole, figures and what hangs on them
  // (the stock is not read when the page opens without a connection), so no skeleton takes the cards and no block leaves
  const keptCopy = useRef<OfflineHome | null>(null);
  if (offline) {
    // only figures are worth keeping: "sem internet" never stays once the connection is back
    keptCopy.current = offline.figures ? offline : null;
  } else if (!cardsPending) {
    keptCopy.current = null;
  }
  const view = offline ?? keptCopy.current;
  // with a connection, after every try failed: the same copy, if the device has it (paliativo dos 1102)
  const failed = useMemo(
    () =>
      online && figuresFailed
        ? offlineHome(
            browserStorage(),
            organizationId,
            timezone,
            Date.now(),
            copyAllowed
          )
        : null,
    [copyAllowed, figuresFailed, online, organizationId, timezone]
  );
  return { failed: failed?.figures ? failed : null, offline, view };
}

interface GoalCardSource {
  offline: OfflineHome | null;
  readsGoals: boolean;
  state: HomeState;
  view: OfflineHome | null;
}

const goalFromCopy = ({ offline, readsGoals, state, view }: GoalCardSource) =>
  view !== null &&
  readsGoals &&
  (offline !== null || state.goals.status === "loading");

/** The card that has the server's links ("Definir meta", the foot, the arrows) is on the page; the copy's card, no card (without a connection or with the session refused) and the skeleton of a read that began again have none. */
function goalCardHasControls(source: GoalCardSource): boolean {
  return (
    !goalFromCopy(source) &&
    source.offline === null &&
    !source.state.sessionRefused &&
    source.state.goals.status !== "loading"
  );
}

/** The goal's card: the copy's without a connection (and until the new read is whole), the server's otherwise. */
function pickGoalBlock({
  controlFocus,
  goal,
  offline,
  readsGoals,
  retryFocus,
  retryGoals,
  state,
  view,
}: {
  controlFocus: RetryFocus;
  goal: GoalView | null;
  offline: OfflineHome | null;
  readsGoals: boolean;
  retryFocus: RetryFocus;
  retryGoals: () => void;
  state: HomeState;
  view: OfflineHome | null;
}): { loading: boolean; node: React.ReactNode } {
  if (view && goalFromCopy({ offline, readsGoals, state, view })) {
    return { loading: false, node: <OfflineGoalBlock goal={view.goal} /> };
  }
  if (offline || state.sessionRefused) {
    return { loading: false, node: null };
  }
  // the estimate only from the server's series of this read, measured on its today (never from the copy)
  const figures = state.figures.status === "ready" ? state.figures.data : null;
  const projectionOf = (target: GoalReadModel) =>
    figures
      ? goalProjection(
          target,
          { before: figures.before.daily, month: figures.month.daily },
          figures.today
        )
      : null;
  const projection = goal?.kind === "active" ? projectionOf(goal.goal) : null;
  const projections: Record<string, GoalProjection | null> = {};
  if (state.goals.status === "ready") {
    for (const target of state.goals.data) {
      projections[target.id] = projectionOf(target);
    }
  }
  return {
    loading: state.goals.status === "loading",
    node: (
      <GoalBlock
        block={state.goals}
        controlFocus={controlFocus}
        onRetry={retryGoals}
        projection={projection}
        projections={projections}
        retryFocus={retryFocus}
        today={figures?.today ?? null}
        view={goal}
      />
    ),
  };
}

/**
 * While the cards are a skeleton of a shape not known yet, nothing comes after them (`Blocks.pending`). While the goals
 * have not answered once, a single full-width skeleton stands in for the blocks under the cards.
 */
function FigureArea({
  attention,
  attentionNotes,
  blocks,
  goal,
  goalPending,
  keep,
  measure,
  note,
}: {
  attention: React.ReactNode;
  attentionNotes: React.ReactNode;
  blocks: Blocks;
  goal: React.ReactNode;
  /** The goal has not been read yet: its card is a thin strip or a tall one, and the blocks under it move with which. */
  goalPending: boolean;
  /** The cards keep the height they had with figures (no connection and no copy). */
  keep: boolean;
  /** The cards with figures are on the screen: their height is the one to keep. */
  measure: boolean;
  /** Stays outside the box of the cards, so that they are not mounted again when it comes or goes. */
  note: React.ReactNode;
}) {
  return (
    <>
      {attention}
      {note}
      {blocks.main ? (
        // a new box for the figures: the skeleton is replaced, not moved, when "Precisa de ação" comes above them
        <KeptHeight
          keep={keep}
          key={blocks.pending ? "skeleton" : "figures"}
          measure={measure}
        >
          {blocks.main}
        </KeptHeight>
      ) : null}
      {blocks.pending ? null : (
        <>
          {attentionNotes}
          {goalPending ? (
            <BlockSkeleton
              className="w-full"
              label="Carregando a meta…"
              lines={5}
            />
          ) : (
            <LowerBlocks
              chart={blocks.chart}
              goal={goal}
              keep={keep}
              measure={measure}
              ranking={blocks.ranking}
              rhythm={blocks.rhythm}
            />
          )}
        </>
      )}
    </>
  );
}

/**
 * The blocks under the cards wait for the first answer of the goals of the store: the height of the goal's card, and
 * so where the blocks under it sit, is that answer's (a tall card, or a thin strip under 960 px of content). A read again of the same store keeps what is on the screen.
 */
function useFirstGoalRead(
  organizationId: string,
  loading: boolean,
  status: HomeState["goals"]["status"]
): boolean {
  const read = useRef<string | null>(null);
  if (status !== "loading") {
    read.current = organizationId;
  }
  return loading && read.current !== organizationId;
}

/**
 * What the check of the stock says when it has no lines: a discreet line under the cards, only with the stock's read
 * and not while the copy is still on the screen after the connection came back: the line would come with the copy and
 * leave with it, pulling every block under the cards up.
 */
function stockNotes(
  hidden: boolean,
  stock: HomeState["stock"],
  copyOnScreen: boolean
): React.ReactNode {
  if (hidden || (copyOnScreen && stock.status === "loading")) {
    return null;
  }
  return <AttentionNotes stock={stock} />;
}

interface HomeRetryFocus {
  figures: RetryFocus;
  goals: RetryFocus;
  title: RefObject<HTMLHeadingElement | null>;
  rhythm: RetryFocus;
  titleRef: (node: HTMLHeadingElement | null) => void;
}

/**
 * Each block answers only for its own "Tentar novamente": the one that leaves the page with the focus sends it to the
 * title "Início", and an error that goes away in another block does not touch the focus. The three hooks share the one
 * title.
 */
function useHomeRetryFocus(state: HomeState): HomeRetryFocus {
  const figures = useFocusTitleWhenGone<HTMLHeadingElement>(
    state.figures.status === "error" && state.figures.retryable
  );
  const goals = useFocusTitleWhenGone<HTMLHeadingElement>(
    state.goals.status === "error" && state.goals.retryable
  );
  const rhythm = useFocusTitleWhenGone<HTMLHeadingElement>(
    state.rhythm.status === "error" && state.rhythm.retryable
  );
  const figuresTitle = figures.title;
  const goalsTitle = goals.title;
  const rhythmTitle = rhythm.title;
  const titleRef = useCallback(
    (node: HTMLHeadingElement | null) => {
      figuresTitle.current = node;
      goalsTitle.current = node;
      rhythmTitle.current = node;
    },
    [figuresTitle, goalsTitle, rhythmTitle]
  );
  return {
    figures: { onBlur: figures.onBlur, onFocus: figures.onFocus },
    goals: { onBlur: goals.onBlur, onFocus: goals.onFocus },
    rhythm: { onBlur: rhythm.onBlur, onFocus: rhythm.onFocus },
    title: goalsTitle,
    titleRef,
  };
}

/**
 * "Precisa de ação" loses the focus when a line of the stock leaves the page, however it leaves: the whole block goes,
 * the read stops being ready, or a new read takes the line out and the block keeps others (a block of two lines
 * becomes the single row, a different element, so the line that stays also loses it). Each stock line answers for its
 * own presence, and the focus events are those of the whole block.
 */
function useAttentionFocus({
  lines,
  title,
}: {
  lines: AttentionLine[];
  title: RefObject<HTMLHeadingElement | null>;
}): { onBlur: (event: FocusEvent<HTMLElement>) => void; onFocus: () => void } {
  const present = new Set(lines.map((line) => line.id));
  const withoutStock = useFocusTitleWhenGone<HTMLHeadingElement>(
    present.has("without-stock"),
    title
  );
  const unknownCost = useFocusTitleWhenGone<HTMLHeadingElement>(
    present.has("unknown-cost"),
    title
  );
  const { onBlur: blurWithoutStock, onFocus: focusWithoutStock } = withoutStock;
  const { onBlur: blurUnknownCost, onFocus: focusUnknownCost } = unknownCost;
  const { release: releaseWithoutStock } = withoutStock;
  const { release: releaseUnknownCost } = unknownCost;
  // the call that moved the focus to the title is done, and the other one must not keep a focus that left the block
  useEffect(() => {
    if (!document.activeElement?.closest("#home-attention")) {
      releaseWithoutStock();
      releaseUnknownCost();
    }
  });
  const onFocus = useCallback(() => {
    focusWithoutStock();
    focusUnknownCost();
  }, [focusWithoutStock, focusUnknownCost]);
  const onBlur = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      blurWithoutStock(event);
      blurUnknownCost(event);
    },
    [blurWithoutStock, blurUnknownCost]
  );
  return { onBlur, onFocus };
}

/**
 * "Atualizar" left old data on the screen. It stays out while the session, the connection, the copy or the period
 * chosen is already saying its own.
 */
function useRefreshNotice({
  busy,
  elsewhere,
  failed,
  onRetry,
  title,
}: {
  busy: boolean;
  elsewhere: readonly unknown[];
  failed: boolean | undefined;
  onRetry: () => void;
  title: RefObject<HTMLHeadingElement | null>;
}): React.ReactNode {
  const shown = Boolean(failed) && !elsewhere.some(Boolean);
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(shown, title);
  return shown ? (
    <ReadErrorNotice
      busy={busy}
      message={REFRESH_FAILED_TEXT}
      onBlur={focus.onBlur}
      onFocus={focus.onFocus}
      onRetry={onRetry}
      tone="warning"
    />
  ) : null;
}

/**
 * The Início. With a connection, the reads of `useHome`; without one, the matrix of § 7.4: the device's copy (only
 * with the runtime on, for a role that reads the results, with the user's lease in force and no refusal of the
 * session), or "sem números" without it; the goal by the rule of § 7.3; the device's own line in "Precisa de
 * atenção" always, and the stock's lines only with a connection. The chosen tab of the chart lives here, so it
 * outlasts the connection going and coming back.
 */
export function HomePage() {
  const { organization, organizationId, organizations } =
    useCurrentOrganization();
  const { timezone } = organization;
  const activeIds = useMemo(
    () => organizations.map((item) => item.id),
    [organizations]
  );
  const {
    online,
    reads,
    refreshFailed,
    reload,
    reloading,
    retryFigures,
    retryGoals,
    retryRhythm,
    serverNow,
    state,
  } = useHome(organizationId, organization.role, timezone);
  const retryFocus = useHomeRetryFocus(state);
  const snapshot = useRuntimeSnapshot();
  const { failed, offline, view } = useOfflineView({
    cardsPending: figuresPending(state),
    figuresFailed: state.figures.status === "error" && state.figures.retryable,
    online,
    organizationId,
    readsReport: reads.report,
    refused: state.sessionRefused || state.copyRefused,
    timezone,
  });
  const goalCard = useFocusTitleWhenGone<HTMLHeadingElement>(
    goalCardHasControls({ offline, readsGoals: reads.goals, state, view }),
    retryFocus.title
  );
  const figures = state.figures.status === "ready" ? state.figures.data : null;
  // the copy, a failed read, no connection and a refused session take the arrow of `Vendas hoje` away, sometimes with
  // its whole card
  const todayArrow = useFocusTitleWhenGone<HTMLHeadingElement>(
    view === null && figures !== null && !state.sessionRefused,
    retryFocus.title
  );
  // with the session refused nothing about the stock is known: only this device's own line can be said
  const stock: HomeState["stock"] =
    state.sessionRefused || offline ? { status: "hidden" } : state.stock;
  const canSellOffline = useLocalWorkspace(organizationId) !== null;
  const refused = snapshot?.counts.rejected ?? 0;
  const soldWithoutCost = figures
    ? figures.month.quality.itemLinesWithUnknownCost
    : null;
  const attentionLines = attentionLinesOf({ refused, soldWithoutCost, stock });
  const attentionFocus = useAttentionFocus({
    lines: attentionLines,
    title: retryFocus.title,
  });
  const goals = state.goals.status === "ready" ? state.goals.data : null;
  const today = figures?.today ?? calendarDayInTimezone(new Date(), timezone);
  const goal = useMemo(
    () => (goals ? pickGoal(goals, today, timezone) : null),
    [goals, today, timezone]
  );
  const firstSteps = useFirstStepsMemory(organizationId);
  const waiting = leftOutText(snapshot);
  const { chosen, period, reloadAll, saysFailed, titleRef } = useChosenPeriod({
    applies: periodApplies({
      failed,
      readsReport: reads.report,
      state,
      view,
    }),
    now: serverNow(),
    online,
    organizationId,
    reload,
    timezone,
    today,
    waiting: periodLeftOut(waiting, view, failed),
  });
  const refreshNotice = useRefreshNotice({
    busy: reloading,
    elsewhere: [state.sessionRefused, view, failed, saysFailed],
    failed: refreshFailed,
    onRetry: reloadAll,
    title: retryFocus.title,
  });
  const retryTitleRef = retryFocus.titleRef;
  const homeTitleRef = useCallback(
    (node: HTMLHeadingElement | null) => {
      retryTitleRef(node);
      titleRef(node);
    },
    [retryTitleRef, titleRef]
  );
  const { blocks, note, oneLine, updated } = state.sessionRefused
    ? { blocks: NO_BLOCKS, oneLine: true, updated: null }
    : pageBlocks({
        canSellOffline,
        chosen,
        failed,
        firstSteps,
        now: new Date(serverNow()),
        offline: view,
        readsReport: reads.report,
        retryFigures,
        retryFocus,
        retryRhythm,
        state,
        timezone,
        today,
        todaySales: {
          focus: todayArrow,
          onOpen: openSalesOfDay,
          title: retryFocus.title,
        },
        waiting,
      });
  const { refresh, refreshing } = refreshGesture(
    online,
    state.sessionRefused,
    reloading,
    reloadAll
  );
  const picked = pickGoalBlock({
    goal,
    offline,
    readsGoals: reads.goals,
    retryFocus: retryFocus.goals,
    controlFocus: { onBlur: goalCard.onBlur, onFocus: goalCard.onFocus },
    retryGoals,
    state,
    view,
  });

  const goalPending = useFirstGoalRead(
    organizationId,
    picked.loading && online,
    state.goals.status
  );

  const attention =
    state.sessionRefused && refused === 0 ? null : (
      <AttentionBlock
        focus={{
          onBlur: attentionFocus.onBlur,
          onFocus: attentionFocus.onFocus,
        }}
        lines={attentionLines}
      />
    );
  const attentionNotes = stockNotes(
    state.sessionRefused || !reads.inventory,
    stock,
    view !== null
  );
  const { explained, offlineText } = offlineLines(
    offline,
    reads.report,
    canSellOffline
  );

  return (
    <HomeRoleProvider value={organization.role}>
      <div className="grid gap-4">
        <HomeHeader
          explained={explained}
          offlineText={offlineText}
          oneLine={oneLine}
          period={period}
          refresh={refresh}
          titleRef={homeTitleRef}
          updated={refreshing ? REFRESHING_TEXT : updated}
        />
        <ReopenedNotice />
        <ClosedStoreLine activeIds={activeIds} />
        {refreshNotice}
        <div
          aria-busy={
            refreshing || (view === null && state.figures.status === "loading")
          }
          className="grid gap-4"
        >
          <FigureArea
            attention={attention}
            attentionNotes={attentionNotes}
            blocks={blocks}
            goal={picked.node}
            goalPending={goalPending}
            keep={explained}
            measure={offline === null && figures !== null && !blocks.pending}
            note={note}
          />
        </div>
      </div>
    </HomeRoleProvider>
  );
}
