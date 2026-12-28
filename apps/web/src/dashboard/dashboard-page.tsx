import { HelpTip } from "@/ui/help-tip";
import { RefreshButton } from "@/ui/refresh-button";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { KPI_STRIP, KpiTileSkeleton } from "@/ui/kpi-card";
import { SectionTabContent, SectionTabs } from "@/ui/section-tabs";
import { LineSkeleton } from "@/ui/skeleton";
import {
  dropNavigationState,
  navigateInApp,
  readNavigationState,
  replaceAddress,
  useAddress,
} from "../app-shell/address";
import { addressWithTab, requestedTab } from "../app-shell/navigation-model";
import { ScreenTitle, TitleLine } from "../app-shell/screen-title";
import { useScreenTab } from "../app-shell/screen-tabs";
import { monthOfDay } from "../expenses/expense-model";
import { useConnectionOnline } from "../lib/browser-connection";
import { useCurrentOrganization } from "../lib/current-organization";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { useStoreToday } from "../lib/use-store-today";
import { calendarDayInTimezone } from "../lib/dates";
import { useRuntimeSnapshot } from "../offline/runtime/runtime-context";
import { waitingChanges } from "../offline/runtime/sync-status";
import { formatLastConfirmed, formatUpdatedAt } from "./dashboard-model";
import { EmptyResult } from "./empty-result";
import { groupGoals } from "./goal-model";
import { GoalsPanel } from "./goals-panel";
import { OfflineCopyNotice } from "./offline-copy-notice";
import { answeredSummary, onScreen } from "./period-on-screen";
import { PeriodPicker } from "./period-picker";
import { QualityBanner } from "./quality-banner";
import { ResultCards } from "./result-cards";
import { ResultChain, ResultChainSkeleton } from "./result-chain";
import { ResultChart, ResultChartSkeleton } from "./result-chart";
import {
  addressWithPeriod,
  copyMonthOf,
  historyLinkState,
  type Period,
  type PeriodPreset,
  type PeriodSelection,
  periodFromSearch,
  periodFromState,
  periodText,
  presetOfPeriod,
  presetPeriod,
  RESULT_PERIOD_STATE,
  samePeriod,
} from "./result-period";
import { comparisonPeriod, resultChipPeriod } from "./result-kpis";
import { useGoals } from "./use-goals";
import {
  type ComparisonDays,
  type ComparisonSales,
  type PeriodSummaryState,
  useComparisonReads,
  usePeriodSummary,
} from "./use-period-summary";
import { SUPPORT_CLASS } from "@/ui/title-class";

const RESULT_TABS = ["resultado", "metas"] as const;

function Heading({
  action,
  actionKeepsWidth,
  titleRef,
  updated,
}: {
  action: ReactNode;
  /** The Resultado's period and "Atualizar" do not shrink: see `TitleLine`. */
  actionKeepsWidth: boolean;
  /** The title takes the focus when a "Tentar novamente" leaves the page under it. */
  titleRef: Ref<HTMLHeadingElement>;
  /** "às 09:00" of the server's read, or null: beside the title, so the line keeps its height either way. */
  updated: string | null;
}) {
  return (
    <header>
      <TitleLine
        action={action}
        actionKeepsWidth={actionKeepsWidth}
        note={updated ? <span>Atualizado {updated}</span> : null}
      >
        <ScreenTitle
          className="focus-ring"
          help={
            <HelpTip about="Resultado">
              Estimativa com as vendas confirmadas e as despesas do período. Não
              é lucro líquido nem dinheiro recebido.
            </HelpTip>
          }
          ref={titleRef}
          tabIndex={-1}
        >
          Resultado
        </ScreenTitle>
      </TitleLine>
    </header>
  );
}

interface ToolbarProps {
  onCustom: (period: Period) => void;
  onPreset: (preset: PeriodPreset) => void;
  onRefresh: () => void;
  period: Period;
  preset: PeriodPreset;
  state: PeriodSummaryState;
  /** The year of the store's today, for the name of the period ("outubro", not "outubro de 2026"). */
  thisYear: string;
  timezone: string;
  /** The store's day: the shortcuts of the period are counted from it. */
  today: string;
}

interface StatusLine {
  /** False when the line must not take room on screen: it is only for the screen reader. */
  seen: boolean;
  text: string;
}

/**
 * What the line under the controls says, only when there is something to say: the device's copy ("Último resultado
 * confirmado"), or the read in progress. While another period loads, the figures of the one before stay on the
 * screen, dimmed, and this line says which they are. The server's time is not on screen here: it is the text of support beside the title
 * (the `sr-only` region says it to the screen reader).
 * Reading the same period again over figures the server gave leaves the line empty on screen: the text would come and
 * go and push the cards down by a line, and the button already says `aria-busy` (its icon turns only under full motion).
 */
function statusLine(
  state: PeriodSummaryState,
  timezone: string,
  period: Period,
  thisYear: string
): StatusLine | null {
  const { isLoading, source, summary } = state;
  if (isLoading) {
    if (!summary) {
      return null;
    }
    return samePeriod(summary.period, period)
      ? { seen: source !== "server", text: "Atualizando…" }
      : {
          seen: true,
          text: `Mostrando ${periodText(summary.period, thisYear)} até o novo período carregar.`,
        };
  }
  return summary && source !== "server"
    ? { seen: true, text: formatLastConfirmed(summary.generatedAt, timezone) }
    : null;
}

/** "às 09:00" of the server's read on screen, or null while the figures are not the server's; the date shows when the read is not of the page's day. */
function updatedText(
  { source, summary }: PeriodSummaryState,
  timezone: string,
  today: string
): string | null {
  return source === "server" && summary
    ? formatUpdatedAt(summary.generatedAt, timezone, today)
    : null;
}

/** The time beside the title: the Resultado tab only, since the Metas have no read of the period to date. */
function headingUpdated(
  tab: string,
  state: PeriodSummaryState,
  timezone: string,
  today: string
): string | null {
  return tab === "resultado" ? updatedText(state, timezone, today) : null;
}

/**
 * The controls of the Resultado, on the line of its title: the period and, beside it, "Atualizar" (the icon alone under
 * 760 px, so the two fit in one row at every width). They are the title's action only on the Resultado tab: the Metas put
 * their own "Atualizar metas" and "Nova meta" on the same line, so it exists on both tabs and the tabs do not move.
 */
function ResultActions({
  onCustom,
  onPreset,
  onRefresh,
  period,
  preset,
  state,
  today,
}: Omit<ToolbarProps, "thisYear" | "timezone">) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-3 min-[47.5rem]:flex-nowrap">
      <div className="min-w-0">
        <PeriodPicker
          onCustom={onCustom}
          onPreset={onPreset}
          period={period}
          preset={preset}
          today={today}
        />
      </div>
      <RefreshButton
        aria-disabled={state.isLoading || undefined}
        busy={state.isLoading}
        className="min-[47.5rem]:shrink-0"
        onClick={state.isLoading ? undefined : onRefresh}
      />
    </div>
  );
}

/**
 * What the line under the title says, only when there is something to say (no height kept for it), in the
 * `aria-live` region that is always in place; with nothing to say on screen it is `sr-only`: it tells the screen reader
 * that the same period is being read again and, once a read ends well, the time: the text of support beside the title is
 * not a live region (it would be read a second time), and a region that goes from "Atualizando…" to empty never says it
 * ended. When a read fails and the server's figures stay on screen, it is left empty: the notice of the failure says it,
 * and the time beside the title is of the read before.
 */
function ResultStatus({
  period,
  state,
  thisYear,
  timezone,
  today,
}: Pick<ToolbarProps, "period" | "state" | "thisYear" | "timezone" | "today">) {
  const updated =
    state.error === null ? updatedText(state, timezone, today) : null;
  const status = statusLine(state, timezone, period, thisYear);
  return (
    <p
      aria-live="polite"
      className={status?.seen ? SUPPORT_CLASS : "sr-only"}
      id="dashboard-updated"
    >
      {status?.text ?? (updated ? `Atualizado ${updated}` : null)}
    </p>
  );
}

/**
 * The result while its first read goes on: the four cards, the chart and the chain as they are with figures, so the
 * page keeps its height when they come. The read in progress is a status for the screen reader.
 */
export function ResultSkeleton({
  canCreateExpense,
}: {
  canCreateExpense: boolean;
}) {
  return (
    <div className="grid gap-4" role="status">
      <span className="sr-only">Carregando o resultado…</span>
      <div className={KPI_STRIP} data-kpi-row="">
        {[0, 1, 2, 3].map((index) => (
          <KpiTileSkeleton key={index} strip />
        ))}
      </div>
      <LineSkeleton />
      <ResultChartSkeleton />
      <ResultChainSkeleton canCreateExpense={canCreateExpense} />
    </div>
  );
}

interface ContentProps {
  /** `expense:create`: the empty period offers the way to a new expense only to who can register one. */
  canCreateExpense: boolean;
  /** Follows the focus inside the figures: when they leave, the screen sends it to the title (`useFocusTitleWhenGone`). */
  focus: Pick<ReturnType<typeof useFocusTitleWhenGone>, "onBlur" | "onFocus">;
  liveFigures: boolean;
  /** The days of the period before the one asked for, for the chips of the cards (null while not read, or when the result's chip cannot exist: `resultChipPeriod`). */
  comparison: ComparisonDays | null;
  /** The same days as `dailySales` read them, for the chips of sales and ticket (null while not read). */
  salesComparison: ComparisonSales | null;
  /** Opens the Histórico on a period; null when the sales cannot be listed to match the card (no connection, or figures from the device's copy). */
  onOpenSales: ((period: Period) => void) | null;
  /** What the person asked for: the figures on screen may still be those of the period before it (AC-3). */
  period: Period;
  state: PeriodSummaryState;
  /** The store's day by the clock, not by the figures on screen: the same that rules the month Despesas opens on. */
  storeToday: string;
  thisYear: string;
  /** The title of the screen, for the focus an arrow of the cards leaves behind. */
  title: RefObject<HTMLHeadingElement | null>;
  timezone: string;
}

function Content({
  canCreateExpense,
  comparison,
  focus,
  liveFigures,
  onOpenSales,
  salesComparison,
  period,
  state,
  storeToday,
  thisYear,
  title,
  timezone,
}: ContentProps) {
  const { summary } = state;
  if (summary === null) {
    return state.isLoading ? (
      <ResultSkeleton
        canCreateExpense={canCreateExpense}
        key={`${period.from}/${period.to}`}
      />
    ) : null;
  }
  // the label is always the period of the figures, never the one asked for while they are still the older ones
  const shown = periodText(summary.period, thisYear);
  const behind = !samePeriod(summary.period, period);
  const stale = behind && state.isLoading;
  // the store's today on the server's clock of the figures, the same that cuts the chart (AC-6)
  const today = calendarDayInTimezone(new Date(summary.generatedAt), timezone);
  if (summary.quality.level === "no_data") {
    return <EmptyResult canCreateExpense={canCreateExpense} period={shown} />;
  }
  return (
    // focus and blur only bubble up from the controls inside, to know whether the focus was on them when the figures leave
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: not an interaction of the block itself
    // biome-ignore lint/a11y/noStaticElementInteractions: see above
    <div
      className={cn(
        "grid gap-4 motion-full:transition-opacity",
        stale && "opacity-60"
      )}
      data-stale={stale ? "" : undefined}
      onBlur={focus.onBlur}
      onFocus={focus.onFocus}
    >
      <ResultCards
        comparison={onScreen(comparison, summary.period, today)}
        onOpenSales={stale ? null : onOpenSales}
        salesComparison={onScreen(salesComparison, summary.period, today)}
        summary={summary}
        title={title}
        today={today}
      />
      <QualityBanner
        liveFigures={liveFigures}
        quality={summary.quality}
        title={title}
      />
      <ResultChart
        source={state.source}
        summary={summary}
        timezone={timezone}
      />
      <ResultChain
        canCreateExpense={canCreateExpense}
        storeToday={storeToday}
        summary={summary}
      />
    </div>
  );
}

/** The cards, the chart and the chain are on screen: there is a read, and it has data. */
function figuresOnScreen(state: PeriodSummaryState): boolean {
  return state.summary !== null && state.summary.quality.level !== "no_data";
}

/** The notice over the device's copy offers "Tentar novamente" when the tab has a connection and the server is what failed. */
function copyRetryOffered(state: PeriodSummaryState, online: boolean): boolean {
  return (
    state.summary !== null &&
    state.source === "cache" &&
    online &&
    state.serverFailed
  );
}

/**
 * The result of a period, and the goals as a second tab (corte resultado-v2). Every figure comes from the server; when it
 * cannot answer, the last confirmed result this device kept for the month is shown as such. Work still waiting on
 * the device is never part of the figures. The two tabs read apart: the goals with their own period, the result with
 * the one chosen here, and each keeps its read when the other is in front (AC-15).
 */
export function DashboardPage() {
  const { organization, organizationId } = useCurrentOrganization();
  const canCreateExpense = hasCapabilityForRole(
    organization.role,
    "expense:create"
  );
  // the first read has only the device's clock to name "hoje"; the server's answer corrects it (below), and the clock
  // moves it only when the store's day turns
  const clockToday = useStoreToday(organization.timezone);
  const [today, setToday] = useState(clockToday);
  const [turnedFrom, setTurnedFrom] = useState(clockToday);
  if (turnedFrom !== clockToday) {
    setTurnedFrom(clockToday);
    setToday(clockToday);
  }
  const [selection, setSelection] = useState<PeriodSelection>(() => {
    const requested = periodFromState(readNavigationState(RESULT_PERIOD_STATE));
    if (requested === null) {
      return periodFromSearch(window.location.search);
    }
    const preset = presetOfPeriod(requested, today);
    return { custom: preset === "custom" ? requested : null, preset };
  });
  useEffect(() => dropNavigationState(RESULT_PERIOD_STATE), []);
  // the period is part of the address like the tab: rewritten in place, so "voltar" leaves the screen instead of walking
  // between periods, and an address that asked for a period that is not valid is corrected to the one on screen
  useLayoutEffect(() => {
    replaceAddress(addressWithPeriod(window.location.href, selection));
  }, [selection]);
  // a step of the browser's history to another address of this route changes the period in it: the screen follows, and
  // the figures are read for it by the same path as a choice in the picker. An address already equal to the selection
  // (the write above, or a step to the same period) changes nothing
  const { search } = useAddress();
  // `search` only wakes the effect: it reads the address itself, which is current after the write above
  useEffect(() => {
    const fromAddress = periodFromSearch(window.location.search);
    if (
      addressWithPeriod(window.location.href, fromAddress) !==
      addressWithPeriod(window.location.href, selection)
    ) {
      setSelection(fromAddress);
    }
  }, [search, selection]);
  const period = useMemo(
    () =>
      presetPeriod(selection.preset, today, selection.custom) ??
      (presetPeriod("this-month", today, null) as Period),
    [selection, today]
  );
  const copyMonth = copyMonthOf(selection.preset, period);
  const [tab, handleTab] = useScreenTab("dashboard", RESULT_TABS);
  // an expense written in Despesas makes the read old: the Resultado reads it again when it is back in front
  const { refresh, state } = usePeriodSummary(
    organizationId,
    period,
    copyMonth,
    tab === "resultado"
  );
  // the period before is read only after the server answered for the period asked, with figures to compare
  const answeredResult = answeredSummary(state, period);
  const compared = answeredResult ? comparisonPeriod(period, today) : null;
  // the engine reads the period before only for a chip the result can have: known days and some known cost
  const comparedResult = answeredResult
    ? resultChipPeriod(answeredResult, today)
    : null;
  const { comparison, salesComparison } = useComparisonReads(
    organizationId,
    compared,
    comparedResult
  );
  // "hoje" is the store's day on the server's clock, the same that cuts the series (AC-1, AC-10): when the device
  // disagrees, the periods are computed again once, from the server's day, and read again. It is applied when a read
  // arrives, not at every change of `today`: right after the clock turned, the figures on screen are still of the read
  // before it and would undo the turn
  const serverSummary =
    state.source === "server" && state.summary ? state.summary : null;
  useEffect(() => {
    if (serverSummary !== null) {
      setToday(
        calendarDayInTimezone(
          new Date(serverSummary.generatedAt),
          organization.timezone
        )
      );
    }
  }, [serverSummary, organization.timezone]);
  const snapshot = useRuntimeSnapshot();
  const online = useConnectionOnline();
  const goals = useGoals(organizationId);
  const copyRetryShown = copyRetryOffered(state, online);
  const liveFigures = online && state.source === "server";
  // both tabs share the one title: each hook moves the focus only for the retry button of its own place
  const resultFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    state.error !== null
  );
  const goalsFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    goals.state.error !== null
  );
  const copyFocus = useFocusTitleWhenGone<HTMLHeadingElement>(copyRetryShown);
  const resultTitle = resultFocus.title;
  // the figures leave with no touch on them: a month that turns with no sale yet (the empty state), or a read that fails with nothing to keep
  const figuresFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    figuresOnScreen(state),
    resultTitle
  );
  const goalsTitle = goalsFocus.title;
  const copyTitle = copyFocus.title;
  const handleTitle = useCallback(
    (title: HTMLHeadingElement | null) => {
      resultTitle.current = title;
      goalsTitle.current = title;
      copyTitle.current = title;
    },
    [copyTitle, goalsTitle, resultTitle]
  );
  // the Metas draw their buttons into the title line: the panel owns the state they act on, the line owns the place
  const [goalsActionsHost, setGoalsActionsHost] = useState<HTMLElement | null>(
    null
  );
  const [initialTab] = useState(
    () => requestedTab("dashboard", window.location.search).value
  );
  // before the effects of the form dialog `?meta=nova` opens: on a phone it pushes its entry over this address
  useLayoutEffect(() => {
    // the links of the Início open the Metas tab: the address keeps it from now on
    if (initialTab === "metas") {
      replaceAddress(
        addressWithTab(window.location.href, "dashboard", "metas")
      );
    }
  }, [initialTab]);
  const handleOpenSales = useCallback((sales: Period) => {
    navigateInApp("/sales/history", historyLinkState(sales));
  }, []);
  const handlePreset = useCallback((preset: PeriodPreset) => {
    setSelection({ custom: null, preset });
  }, []);
  const handleCustom = useCallback((custom: Period) => {
    setSelection({ custom, preset: "custom" });
  }, []);

  const inProgress =
    goals.state.isLoading || goals.state.error !== null
      ? 0
      : groupGoals(goals.state.goals).active.length;

  return (
    <div className="grid gap-4">
      <Heading
        actionKeepsWidth={tab === "resultado"}
        titleRef={handleTitle}
        updated={headingUpdated(tab, state, organization.timezone, today)}
        action={
          tab === "resultado" ? (
            <ResultActions
              onCustom={handleCustom}
              onPreset={handlePreset}
              onRefresh={refresh}
              period={period}
              preset={selection.preset}
              state={state}
              today={today}
            />
          ) : (
            <div className="flex items-start gap-2" ref={setGoalsActionsHost} />
          )
        }
      />
      <SectionTabs
        label="Resultado e metas"
        onValueChange={handleTab}
        tabs={[
          { label: "Resumo", value: "resultado" },
          {
            label: (
              <>
                Metas
                {inProgress > 0 ? (
                  <Badge variant="secondary">
                    {inProgress}
                    <span className="sr-only"> em andamento</span>
                  </Badge>
                ) : null}
              </>
            ),
            value: "metas",
          },
        ]}
        value={tab}
      >
        <SectionTabContent className="grid gap-4" value="resultado">
          <ResultStatus
            period={period}
            state={state}
            thisYear={today.slice(0, 4)}
            timezone={organization.timezone}
            today={today}
          />
          {state.summary && state.source === "cache" ? (
            <OfflineCopyNotice
              generatedAt={state.summary.generatedAt}
              online={
                copyRetryShown
                  ? {
                      busy: state.isLoading,
                      onBlur: copyFocus.onBlur,
                      onFocus: copyFocus.onFocus,
                      onRetry: refresh,
                    }
                  : undefined
              }
              timezone={organization.timezone}
              waitingChanges={snapshot ? waitingChanges(snapshot) : 0}
            />
          ) : null}
          {state.error ? (
            <ReadErrorNotice
              busy={state.isLoading}
              message={state.error}
              onBlur={resultFocus.onBlur}
              onFocus={resultFocus.onFocus}
              onRetry={refresh}
              tone={state.refreshFailed ? "warning" : "destructive"}
            />
          ) : null}
          <div aria-busy={state.isLoading} className="grid gap-4">
            <Content
              canCreateExpense={canCreateExpense}
              comparison={comparison}
              focus={figuresFocus}
              liveFigures={liveFigures}
              salesComparison={salesComparison}
              onOpenSales={liveFigures ? handleOpenSales : null}
              period={period}
              state={state}
              storeToday={clockToday}
              thisYear={today.slice(0, 4)}
              title={resultTitle}
              timezone={organization.timezone}
            />
          </div>
        </SectionTabContent>
        {/* kept mounted: a goal being typed is still there when the person comes back from the other tab */}
        <SectionTabContent keepMounted value="metas">
          <GoalsPanel
            actionsHost={goalsActionsHost}
            goals={goals}
            month={monthOfDay(today)}
            organizationId={organizationId}
            retryFocus={goalsFocus}
            timezone={organization.timezone}
            today={today}
          />
        </SectionTabContent>
      </SectionTabs>
    </div>
  );
}
