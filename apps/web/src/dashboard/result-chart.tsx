import { useCallback, useId, useMemo } from "react";
import { useFocusTitleWhenGone } from "@/lib/use-focus-title-when-gone";
import {
  CHART_CONNECTION_BACK,
  useReconnectNotice,
} from "@/lib/use-reconnect-notice";
import { cn } from "@/lib/utils";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { BlockHeader as Heading } from "@/ui/block-header";
import { CardFrame, CardFrameHeader, CardFramePanel } from "@/ui/card";
import { ChartDataTable } from "@/ui/charts/chart-data-table";
import {
  EXTRA_HEIGHT,
  OnDemandAreaChart,
  useChartsFailed,
} from "@/ui/charts/on-demand";
import { EmptyState } from "@/ui/empty-state";
import { Money } from "@/ui/money";
import { RetryButton } from "@/ui/retry-button";
import { TotalValueSkeleton } from "@/ui/skeleton";
import { SlowReadNote } from "@/ui/slow-read-note";
import { useConnectionOnline } from "../lib/browser-connection";
import { calendarDayInTimezone } from "../lib/dates";
import { formatBrlAmount } from "../lib/format";
import {
  MASKED_MONEY,
  MASKED_SPOKEN,
  maskMoney,
  useHiddenValues,
} from "../lib/hidden-values";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { useIsMobile } from "../lib/use-mobile";
import { NET_SALES_LABEL, NO_SALES_IN_PERIOD } from "./dashboard-model";
import { missingInformed, missingInputOf } from "./missing-input";
import { periodText } from "./result-period";
import {
  axisMoney,
  bestMark,
  bestRowText,
  chartNumber,
  costParts,
  costSeries,
  costsKnown,
  costText,
  hasAnyValue,
  moneyText,
  type ResultRow,
  type ResultSeries,
  readingNote,
  resultSeries,
  supportParts,
  unknownDaysCount,
} from "./result-series";
import { SUPPORT_CLASS } from "@/ui/title-class";

const TITLE_ID = "dashboard-chart-title";
const EMPTY_CELL = "—";

/** Loading the page again is how the chart asks for its chunk once more: the form is not kept on the address. */
function reloadPage() {
  window.location.reload();
}

/** The text of the Resultado when the chart does not open: the totals sit above the chart and the table below it. */
export function ChartFailed() {
  const online = useConnectionOnline();
  const { onBlur, onFocus, title } =
    useFocusTitleWhenGone<HTMLParagraphElement>(online);
  const reconnected = useReconnectNotice(online, CHART_CONNECTION_BACK);
  return (
    <div className="grid justify-items-start gap-2">
      <p
        className={cn(SUPPORT_CLASS, "focus-ring rounded-sm")}
        ref={title}
        tabIndex={-1}
      >
        {online
          ? "O gráfico não abriu. Os totais estão acima e a tabela, abaixo."
          : "O gráfico abre quando a conexão voltar. Os totais estão acima e a tabela, abaixo."}
      </p>
      {online ? (
        <RetryButton onBlur={onBlur} onClick={reloadPage} onFocus={onFocus} />
      ) : null}
      <p className="sr-only" role="status">
        {reconnected}
      </p>
    </div>
  );
}

const COLUMNS_WITH_COSTS = (unit: string) =>
  [
    { header: unit === "mês" ? "Mês" : "Dia" },
    { header: NET_SALES_LABEL, numeric: true },
    { header: "Custos", numeric: true },
    { header: `Resultado do ${unit}`, numeric: true },
    { header: "Despesas do período", numeric: true },
  ] as const;

function isNegative(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().startsWith("-");
}

const RESULT_CELL = 3;

/**
 * The table of the numbers: every day (or month) with its sales, its costs, its result and its expenses. Invisible, it is
 * the way to the numbers for a screen reader (the chart's `aria-details` points at it); shown, it is what stays when the
 * chart does not open. A day whose cost is unknown says "sem custo", never a zero.
 */
export function NumbersTable({
  hasCosts,
  id,
  series,
  visible,
}: {
  hasCosts: boolean;
  id: string;
  series: ResultSeries;
  visible: boolean;
}) {
  const unit = series.grouped ? "mês" : "dia";
  const columns = hasCosts
    ? COLUMNS_WITH_COSTS(unit)
    : ([
        { header: unit === "mês" ? "Mês" : "Dia" },
        { header: NET_SALES_LABEL, numeric: true },
      ] as const);
  return (
    <ChartDataTable
      caption={`Vendas e custos de cada ${unit} do período`}
      columns={columns}
      footer={
        series.afterToday
          ? `Depois de hoje: despesas ${formatBrlAmount(series.afterToday)}`
          : undefined
      }
      id={id}
      rows={series.rows.map((row: ResultRow) => ({
        cells: hasCosts
          ? [
              row.tableLabel,
              formatBrlAmount(row.netSales),
              costText(row.costs, series.missing),
              costText(row.operatingResult, series.missing),
              row.expenses ? formatBrlAmount(row.expenses) : EMPTY_CELL,
            ]
          : [row.tableLabel, formatBrlAmount(row.netSales)],
        key: row.key,
        ...(hasCosts && isNegative(row.operatingResult)
          ? { negativeCells: [RESULT_CELL] }
          : {}),
      }))}
      visible={visible}
    />
  );
}

/** What the block says in place of the cost line when the costs of the days were not sent at all: no zero is made up. */
function costsNote(fromCopy: boolean): string {
  return fromCopy
    ? "Esta cópia guardada não tem os custos por dia."
    : "Os custos por dia não estão disponíveis agora.";
}

const NOTE_RESERVE = "min-h-5.5";

/**
 * What the legend of the header names: the sales line, the cost line when it is drawn, and the hatch of an unknown day.
 * `shown` false is a card with nothing to name (no cost line sent, or nothing to draw).
 */
interface LegendModel {
  costs: boolean;
  hatched: boolean;
  hatchedText: string;
  shown: boolean;
}

const LEGEND_COSTS = "Custos";

/** The cost line is drawn unless every day is a known zero; an unknown day (null) is drawn, hatched, so the legend names it too. */
function costLineDrawn(costs: readonly (number | null)[]): boolean {
  return !costs.every((value) => value === 0);
}
const COST_DASH = "5,4";

function legendOf(series: ResultSeries, drawn: boolean): LegendModel {
  const hatchedText = `${series.grouped ? "mês com dia" : "dia"} ${missingInformed(series.missing)}`;
  if (!series.costsSent || series.rows.length === 0 || !drawn) {
    return { costs: false, hatched: false, hatchedText, shown: false };
  }
  const costs = costSeries(series.rows);
  return {
    costs: costLineDrawn(costs),
    hatched: costs.some((value) => value === null),
    hatchedText,
    shown: true,
  };
}

function LegendLine({ dash, color }: { color: string; dash?: string }) {
  return (
    <svg aria-hidden="true" height={8} width={16}>
      <line
        stroke={color}
        strokeDasharray={dash}
        strokeLinecap="round"
        strokeWidth={2}
        x1={1}
        x2={15}
        y1={4}
        y2={4}
      />
    </svg>
  );
}

function LegendHatch() {
  return (
    <svg aria-hidden="true" height={10} width={10}>
      <rect
        fill="var(--chart-unknown)"
        fillOpacity={0.08}
        height={10}
        width={10}
      />
      {[2, 6, 10, 14].map((offset) => (
        <line
          key={offset}
          stroke="var(--chart-unknown)"
          strokeWidth={2}
          x1={offset - 10}
          x2={offset}
          y1={10}
          y2={0}
        />
      ))}
    </svg>
  );
}

/**
 * An absent name keeps its place unseen (`invisible` leaves it out of the accessibility tree too), so the names take the
 * same room, wrap at the same width and the card keeps its height with and without them. From 760 px, where the names
 * sit at the right of the title, the unseen one goes first, so what is drawn stays against the right edge.
 */
const LEGEND_ABSENT = "invisible md:order-first";
const HATCH_LONGEST = "mês com dia sem custo informado";

/**
 * The names of the lines, each with its own trace (color is never the only sign), on the right of the header of the card
 * as the blocks of the Início put what they show at the side of the title; below 760 px the list sits under the title,
 * aligned to the left and wrapping, with the three names laid out whatever is drawn.
 */
function HeaderLegend({ legend }: { legend: LegendModel }) {
  const item = (present: boolean) =>
    cn("flex items-center gap-1.5", !present && LEGEND_ABSENT);
  const hatched = legend.shown && legend.hatched;
  return (
    <ul
      aria-hidden={legend.shown ? undefined : "true"}
      className="flex min-w-0 flex-wrap justify-start gap-x-4 gap-y-1 text-muted-foreground text-xs md:justify-end"
      {...(legend.shown ? { "data-chart-legend": "" } : {})}
    >
      <li className={item(legend.shown)}>
        <LegendLine color="var(--chart-sales)" />
        {NET_SALES_LABEL}
      </li>
      <li className={item(legend.shown && legend.costs)}>
        <LegendLine color="var(--chart-context)" dash={COST_DASH} />
        {LEGEND_COSTS}
      </li>
      <li
        className={item(hatched)}
        {...(hatched ? { "data-chart-legend-unknown": "" } : {})}
      >
        <LegendHatch />
        <span className="grid">
          <span className="col-start-1 row-start-1">{legend.hatchedText}</span>
          <span
            aria-hidden="true"
            className="invisible col-start-1 row-start-1"
          >
            {HATCH_LONGEST}
          </span>
        </span>
      </li>
    </ul>
  );
}

/** The title with its one (i): what the costs are and what the two lines are, when there are lines to say. */
function ChartHeader({
  help,
  legend,
  unit,
}: {
  help: string | null;
  legend: LegendModel;
  unit: string;
}) {
  const title = `Vendas × custos por ${unit}`;
  return (
    <BlockHeader
      aside={<HeaderLegend legend={legend} />}
      className="md:flex-wrap"
      {...(help ? { help: { about: title, text: help } } : {})}
      id={TITLE_ID}
      title={title}
    />
  );
}

/**
 * The totals written above the drawing (AC-5): the numbers hold without it. The costs only when the line is drawn.
 * Each total is as wide as its own value, which never breaks, so a long one takes a line when the two do not fit side by side.
 */
function Totals({
  costsTotal,
  salesTotal,
}: {
  costsTotal: string | null;
  salesTotal: string;
}) {
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2">
      <div className="grid gap-0.5">
        <dt className={SUPPORT_CLASS}>{NET_SALES_LABEL}</dt>
        <dd className="flex h-6 items-center font-semibold text-value-md">
          <Money size="md" split text={formatBrlAmount(salesTotal)} />
        </dd>
      </div>
      {costsTotal ? (
        <div className="grid gap-0.5">
          <dt className={SUPPORT_CLASS}>Custos</dt>
          <dd className="flex h-6 items-center font-semibold text-value-md">
            <Money size="md" split text={formatBrlAmount(costsTotal)} />
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

/**
 * The numbers a drawing is given: the sales, the costs when they are sent (`null` on a day whose cost is unknown:
 * hatched, never a zero) and the note of a day. Memoized, so the layout is not redone.
 */
function useDrawingData(series: ResultSeries, thisYear: string) {
  const { costsSent, grouped, missing, rows } = series;
  const data = useMemo(
    () =>
      rows.map((row) => ({
        label: row.label,
        value: chartNumber(row.netSales),
      })),
    [rows]
  );
  const secondary = useMemo(() => {
    if (!costsSent) {
      return null;
    }
    const costs = costSeries(rows);
    if (!costLineDrawn(costs)) {
      return null;
    }
    return {
      color: "var(--chart-context)" as const,
      data: rows.map((row, index) => ({
        label: row.label,
        value: costs[index] ?? null,
      })),
      legend: LEGEND_COSTS,
      legendInHeader: true,
      name: "Custos",
      unknown: {
        // a month with one unknown day is unknown as a whole (never a partial sum): the hatch names it so
        legend: `${grouped ? "mês com dia" : "dia"} ${missingInformed(missing)}`,
        text: missingInformed(missing),
      },
    };
  }, [costsSent, grouped, missing, rows]);
  const [hidden] = useHiddenValues();
  const noteOf = useCallback(
    (index: number) =>
      [readingNote(rows[index], missing, thisYear), bestMark(series, index)]
        .filter((part): part is string => part !== null)
        .join(" · ") || null,
    [missing, rows, series, thisYear]
  );
  const note = useCallback(
    (index: number) => {
      const text = noteOf(index);
      return text && hidden ? maskMoney(text) : text;
    },
    [hidden, noteOf]
  );
  const spoken = useCallback(
    (index: number) => {
      const text = noteOf(index);
      return text && hidden ? maskMoney(text, MASKED_SPOKEN) : text;
    },
    [hidden, noteOf]
  );
  return { data, note, secondary, spoken };
}

const maskedValue = () => MASKED_MONEY;
const spokenMasked = () => MASKED_SPOKEN;
const noAxis = () => "";

/**
 * The height of the plot of the Início (140 px on a phone, 200 from 760 px), one for every period and every cost
 * state, so the card of the chart never changes its box and the two screens draw the same area.
 */
function usePlotHeight() {
  const still = useIsMobile();
  return { height: still ? 140 : 200, still };
}

/**
 * The area chart of the charts chunk, with the sales and the dashed cost line, broken on a hatched day whose cost is
 * unknown (AC-9).
 */
function Drawing({
  details,
  empty,
  label,
  series,
  thisYear,
}: {
  details: string;
  empty: boolean;
  label: string;
  series: ResultSeries;
  thisYear: string;
}) {
  const { data, note, secondary, spoken } = useDrawingData(series, thisYear);
  const [hidden] = useHiddenValues();
  const { height, still } = usePlotHeight();
  return (
    <OnDemandAreaChart
      color="var(--chart-sales)"
      data={data}
      details={details}
      failed={<ChartFailed />}
      {...(empty ? { empty: `${NO_SALES_IN_PERIOD}.` } : {})}
      formatAxis={hidden ? noAxis : axisMoney}
      formatSpoken={hidden ? spokenMasked : moneyText}
      formatValue={hidden ? maskedValue : moneyText}
      {...(hidden ? {} : { axisUnit: "R$" })}
      axisBottom={!still}
      height={height}
      label={hidden ? maskMoney(label, MASKED_SPOKEN) : label}
      legend={NET_SALES_LABEL}
      name="Vendas"
      rangeLabel={series.grouped ? "Mês" : "Dia"}
      readingAtRest={false}
      readingNote={note}
      spokenNote={spoken}
      still={still}
      {...(secondary ? { secondary } : {})}
      yLines={still ? 3 : 4}
    />
  );
}

/** What goes between the totals and the table: the drawing, or the sentence that says why there is none. */
function Body({
  details,
  label,
  series,
  thisYear,
}: {
  details: string;
  label: string;
  series: ResultSeries;
  thisYear: string;
}) {
  if (series.rows.length === 0) {
    return (
      <EmptyState afterRead bare title="Este período ainda não começou." />
    );
  }
  // a period with returns only still has a drawing: "Sem vendas" is for a period with nothing in it
  return (
    <div className="-mt-2 max-w-3xl">
      <Drawing
        details={details}
        empty={!hasAnyValue(series.rows, series.costsDrawn)}
        label={label}
        series={series}
        thisYear={thisYear}
      />
    </div>
  );
}

interface ResultChartProps {
  /** `cache` when the figures are this device's copy: the line under the title says so (AC-16). */
  source: "cache" | "server";
  summary: StoredPeriodSummary;
  timezone: string | null;
}

/**
 * "Vendas × custos por dia" (AC-4 to AC-12): the sales of each day and the costs against them, hatched and broken on a
 * day whose cost is unknown (AC-9). The total of sales and the total of costs are written above the drawing; the best
 * day is written for the screen reader only (`sr-only`). The table of every day closes the card: invisible, tied to the
 * chart by `aria-details`, and shown in the place of the drawing when the charts chunk does not open. The period is
 * cut at the store's today, read from the server's clock; what the days to come cost closes the table.
 */
export function ResultChart({ source, summary, timezone }: ResultChartProps) {
  const numbersId = useId();
  const drawingFailed = useChartsFailed();
  const [hidden] = useHiddenValues();
  const { afterToday, daily, granularity } = summary;
  const today = calendarDayInTimezone(new Date(summary.generatedAt), timezone);
  const series = useMemo(
    () =>
      daily
        ? resultSeries(daily, today, {
            afterToday,
            granularity,
            missing: missingInputOf(summary.quality),
          })
        : null,
    [afterToday, daily, granularity, summary.quality, today]
  );
  if (!(daily && series)) {
    return null;
  }

  const { costsDrawn, costsSent: sent, days, rows } = series;
  const unknown = days.unknown > 0;
  const range = periodText(summary.period, today.slice(0, 4));
  const best = bestRowText(series);
  const support = supportParts(series, summary.chain);
  const salesTotal = summary.cards.netSales;
  // the total of the costs only when every day is known: never the sum of the known days as the total (AC-9)
  const costsTotal = costsKnown(daily)
    ? costParts(summary.chain, summary.quality).total
    : null;
  const label = `Vendas líquidas${costsDrawn ? " e custos" : ""} por ${series.grouped ? "mês" : "dia"}, ${range}: ${formatBrlAmount(salesTotal)} de vendas${costsTotal ? ` e ${formatBrlAmount(costsTotal)} de custos` : ""}${unknown ? `. ${unknownDaysCount({ ...days, input: series.missing })}` : ""}`;

  return (
    <Block aria-labelledby={TITLE_ID}>
      <ChartHeader
        help={support.tail}
        legend={legendOf(series, hasAnyValue(rows, costsDrawn))}
        unit={series.grouped ? "mês" : "dia"}
      />
      <BlockPanel className="grid grid-cols-[minmax(0,1fr)] gap-2">
        <Totals costsTotal={costsTotal} salesTotal={salesTotal} />
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-2 gap-y-1",
            SUPPORT_CLASS,
            NOTE_RESERVE
          )}
        >
          {support.count && series.days.month === null ? (
            <span>{support.count}</span>
          ) : null}
          {sent ? null : <span>{costsNote(source === "cache")}</span>}
        </div>
        {best ? (
          <p className="sr-only">{hidden ? maskMoney(best) : best}</p>
        ) : null}
        <Body
          details={numbersId}
          label={label}
          series={series}
          thisYear={today.slice(0, 4)}
        />
        {rows.length > 0 ? (
          <NumbersTable
            hasCosts={sent}
            id={numbersId}
            series={series}
            visible={drawingFailed}
          />
        ) : null}
      </BlockPanel>
    </Block>
  );
}

/**
 * The card while the figures are read: the header, the labels of the totals, the line of the note and the box of the plot
 * with its floor, at the heights they have with figures, so nothing moves when they come. Under the
 * line of the note goes the "Demorando mais que o normal" of a read that takes long.
 */
export function ResultChartSkeleton() {
  const { height } = usePlotHeight();
  return (
    <CardFrame>
      <CardFrameHeader aria-hidden="true">
        <Heading
          aside={
            <HeaderLegend
              legend={{
                costs: true,
                hatched: false,
                hatchedText: "dia sem custo informado",
                shown: true,
              }}
            />
          }
          id="dashboard-chart-loading"
          title="Vendas × custos por dia"
        />
      </CardFrameHeader>
      <CardFramePanel className="grid grid-cols-[minmax(0,1fr)] gap-2">
        <div aria-hidden="true" className="flex flex-wrap gap-x-6 gap-y-2">
          {[NET_SALES_LABEL, "Custos"].map((name) => (
            <div className="grid gap-0.5" key={name}>
              <span className={SUPPORT_CLASS}>{name}</span>
              <TotalValueSkeleton size="summary" />
            </div>
          ))}
        </div>
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-2 gap-y-1",
            SUPPORT_CLASS,
            NOTE_RESERVE
          )}
        >
          <SlowReadNote announce={false} />
        </div>
        <div
          aria-hidden="true"
          className="relative -mt-2 w-full"
          data-chart-loading=""
          style={{ height: height + EXTRA_HEIGHT }}
        >
          <div
            className="absolute inset-x-0 border-border border-t"
            style={{ bottom: 32 }}
          />
        </div>
      </CardFramePanel>
    </CardFrame>
  );
}
