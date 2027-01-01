import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { OnDemandSparkline } from "@/ui/charts/on-demand";
import {
  DeltaChip,
  HeroValue,
  KPI_STRIP_PAIRS,
  type KpiRange,
  KpiTile,
  KpiTileSkeleton,
} from "@/ui/kpi-card";
import { TextLink } from "@/ui/text-link";
import {
  ESTIMATED_RESULT_LABEL,
  isIncompleteEstimate,
} from "../dashboard/dashboard-model";
import type { MissingDays } from "../dashboard/missing-input";
import { resultAddress } from "../dashboard/result-period";
import { resultKpis, untilText } from "../dashboard/result-kpis";
import { type SalesCoverFocus, useSalesCover } from "../dashboard/sales-cover";
import type {
  ComparisonDays,
  ComparisonSales,
} from "../dashboard/use-period-summary";
import { useHiddenValues } from "../lib/hidden-values";
import {
  cogsCoverageOf,
  type StoredPeriodSummary,
} from "../lib/period-summary-cache";
import { useIsMobile } from "../lib/use-mobile";
import {
  dayReading,
  type KpiReading,
  type MonthKpis,
  monthKpis,
  todayIsQuiet,
  todaySeries,
  unknownDaysFit,
  unknownDaysText,
} from "./home-kpis";
import {
  chartValue,
  monthTitle,
  shortDate,
  TODAY_LINE_DAYS,
} from "./home-model";
import { kpiStripParts, SPARK_HEIGHT, spoken } from "./kpi-strip-parts";
import type { HomeFigures } from "./use-home";

/**
 * The tiles of the Início, four equal ones in one grid: Vendas hoje, Vendas do período, Resultado estimado and Ticket
 * médio. Each is about 92 px: the name with the (i), the number with the sparkline to its right, and one line of
 * support. Passing the pointer or dragging the finger over a sparkline, or the arrows on its keyboard control, reads one
 * day: the number and the count follow it, and the date takes the place of the chip. The three of the period read the
 * same day together; `Vendas hoje` reads alone (its series is another) and does not follow the period. Leaving,
 * everything goes back to rest. The grid is two columns up to 1279 px and one strip of four from there; on a phone (two
 * columns of about 150 px) the sparkline goes under the number and the name may take two lines, and the sparklines are
 * drawn finished, with no entrance; the reading by the finger stays. `Vendas hoje` draws no line while today has no sale
 * and no return: the `TODAY_LINE_DAYS` days would end in a fall that is only the day not having started.
 */

/** No day: the same array on every render, so a copy without the series does not redo the memoized series. */
const NO_DAYS: readonly never[] = [];

const TODAY_NOTE =
  "Sempre o dia de hoje; os outros cartões seguem o período escolhido.";

/** What the (i) of `Vendas hoje` says of its line: the last `TODAY_LINE_DAYS` days, not the hours of today. */
export const TODAY_LINE_WINDOW = `linha: últimos ${TODAY_LINE_DAYS} dias`;

export const TODAY_RANGE_LABEL = `Vendas por dia, últimos ${TODAY_LINE_DAYS} dias`;

const CUMULATIVE_LINE_WINDOW = "linha: acumulado";

// not "dia a dia": over a long period each point of the line is a month
const TICKET_LINE_WINDOW = "linha: média acumulada";

const TODAY_TITLE = "Vendas hoje";
const TICKET_TITLE = "Ticket médio";

const TODAY_HELP = { about: TODAY_TITLE, text: TODAY_NOTE };

/** The first period of a help, or the "; não é lucro líquido nem caixa" that closes the clause of the result. */
const FIRST_CLAUSE_END = /;|\.(?=\s|$)/;

/** `help` with `aside` in parentheses inside its first sentence: a (i) has two at most, so an aside is not one more. */
export function withAside(help: string, aside: string): string {
  return help.replace(FIRST_CLAUSE_END, (end) => ` (${aside})${end}`);
}

export function chipOf(reading: KpiReading) {
  return reading.delta ? <DeltaChip delta={reading.delta} /> : undefined;
}

/** The reading of a sparkline: the index read (null at rest), set by the pointer and by the keyboard control. */
function useReading(): [
  number | null,
  (index: number | null) => void,
  () => void,
] {
  const [index, setIndex] = useState<number | null>(null);
  const clear = useCallback(() => setIndex(null), []);
  return [index, setIndex, clear];
}

/** Leitor de tela não anuncia texto que muda no mesmo quadro em que a região vira `aria-live`: o texto volta depois desta espera. */
const LIVE_RESTORE_MS = 100;

/** The way from `Vendas hoje` to the Histórico, given only over the server's figures with a connection. */
export interface TodaySales {
  /** Follows the focus of the arrow for when the whole card leaves the page. */
  focus: SalesCoverFocus & { release: () => void };
  onOpen: (day: string) => void;
  /** The title of the screen: where the focus goes when the arrow leaves under it. */
  title: RefObject<HTMLHeadingElement | null>;
}

function TodayTile({
  figures,
  sales,
  still,
}: {
  figures: HomeFigures;
  sales: TodaySales | undefined;
  still: boolean;
}) {
  const [hidden] = useHiddenValues();
  const before = figures.before.daily ?? NO_DAYS;
  const month = figures.month.daily ?? NO_DAYS;
  const series = useMemo(
    () => todaySeries(before, month, figures.today),
    [before, month, figures.today]
  );
  const [index, setIndex, clear] = useReading();
  const [keyboard, setKeyboard] = useState(false);
  const restore = useRef<number | undefined>(undefined);
  const cancelRestore = useCallback(() => {
    window.clearTimeout(restore.current);
    restore.current = undefined;
  }, []);
  useEffect(() => cancelRestore, [cancelRestore]);
  const releaseArrow = sales?.focus.release;
  const read = useCallback(
    (next: number | null) => {
      cancelRestore();
      // a day being read takes the arrow away: the mark of its focus goes with it, or a later drop of the connection
      // would take a loose focus to the title
      if (next !== null) {
        releaseArrow?.();
      }
      setIndex(next);
    },
    [cancelRestore, releaseArrow, setIndex]
  );
  const last = series.length - 1;
  const day = series[index ?? last]?.date ?? figures.today;
  const reading = dayReading(before, month, day, figures.today);
  const values = useMemo(
    () => series.map((entry) => chartValue(entry.netSales)),
    [series]
  );
  const quiet = todayIsQuiet(series);
  const soldToday = series[last]?.salesCount ?? 0;
  // none while a day is read: the number and the count on the card are that day's
  const cover = useSalesCover({
    count: soldToday,
    outer: sales?.focus,
    pairs: true,
    title: sales?.title,
    way:
      sales && index === null && soldToday > 0
        ? { onOpen: () => sales.onOpen(figures.today), when: "de hoje" }
        : null,
  });
  const range: KpiRange = {
    label: TODAY_RANGE_LABEL,
    max: last,
    onBlur: () => {
      setKeyboard(false);
      cancelRestore();
      restore.current = window.setTimeout(clear, LIVE_RESTORE_MS);
    },
    onChange: read,
    onFocus: () => {
      cancelRestore();
      setKeyboard(true);
    },
    value: index ?? last,
    valueText: spoken(reading.date || "Hoje", reading, hidden),
  };
  return (
    <KpiTile
      chip={chipOf(reading)}
      cover={cover}
      date={index === null ? undefined : reading.date || undefined}
      entity="sales"
      help={{
        about: TODAY_TITLE,
        text: quiet ? reading.help : withAside(reading.help, TODAY_LINE_WINDOW),
      }}
      id="home-today"
      note={reading.count}
      pairs
      strip
      {...(quiet
        ? {}
        : {
            range,
            spark: (
              <OnDemandSparkline
                color="var(--chart-sales)"
                domain="zero"
                height={SPARK_HEIGHT}
                onRead={read}
                readIndex={index}
                still={still}
                values={values}
              />
            ),
          })}
      title={
        day === figures.today ? TODAY_TITLE : `Vendas em ${shortDate(day)}`
      }
      titleLive={!keyboard}
      value={<HeroValue amount={reading.value} reading={index !== null} tile />}
    />
  );
}

/** The sign of an estimate that is not whole, always in sight on the support line of the Resultado. */
export function IncompleteSign() {
  return (
    <span
      className="inline-flex items-center gap-1 font-medium text-warning"
      data-kpi-incomplete=""
    >
      <TriangleAlertIcon aria-hidden="true" className="size-3 shrink-0" />
      Incompleta
    </span>
  );
}

/** What the sign adds, after the rest of the line: the cause when no cost is known, else the days with no cost, when they fit the words. */
export function incompleteDetail({
  missing,
  noCost,
}: {
  missing: MissingDays | null;
  noCost: boolean;
}) {
  if (noCost) {
    return (
      <>
        <span aria-hidden="true" className="mr-[0.34375rem]">
          ·
        </span>
        <span data-kpi-no-cost="">
          Sem custo informado
          <span className="sr-only">: não dá para estimar.</span>
        </span>
      </>
    );
  }
  return missing && unknownDaysFit(missing) ? (
    <>
      <span aria-hidden="true" className="mr-[0.34375rem]">
        ·
      </span>
      <span data-kpi-unknown="">{unknownDaysText(missing)}</span>
    </>
  ) : null;
}

/** What the three tiles of the month are made of: the month of today's figures, or the period the person chose. */
export type MonthSource =
  | { figures: HomeFigures; kind: "month" }
  | PeriodSource;

export interface PeriodSource {
  comparison: ComparisonDays | null;
  kind: "period";
  salesComparison: ComparisonSales | null;
  summary: StoredPeriodSummary;
  today: string;
}

/** The tiles' model in the shape both sources give: the readings, the drawings, and the words that name the period. */
interface MonthModel {
  cards: StoredPeriodSummary["cards"];
  kpis: Pick<MonthKpis, "days" | "read" | "series" | "result">;
  labels: { result: string; sales: string; ticket: string };
  noCost: boolean;
  /** "em outubro", or "do período": what the tile of Vendas is of, in the words read after its title. */
  of: string;
  /** The result has days with no cost informed: the month of today says it by its quality line, a period by its days. */
  partialDays: boolean;
  quality: StoredPeriodSummary["quality"];
  /** Taken from the figures on screen, never from a selection still being read. */
  resultHref: string;
  until: (read: KpiReading, index: number | null) => string;
}

function monthModel(
  figures: HomeFigures,
  addressDay = figures.today
): MonthModel {
  const { cards, quality } = figures.month;
  const before = figures.before.daily ?? NO_DAYS;
  const month = figures.month.daily ?? NO_DAYS;
  const kpis = monthKpis(before, month, figures.today, cards, quality);
  const name = monthTitle(figures.today).toLowerCase();
  return {
    cards,
    kpis,
    labels: {
      result: "Resultado estimado, acumulado por dia",
      sales: `Vendas em ${name}, acumulado por dia`,
      ticket: "Ticket médio, por dia do mês",
    },
    noCost: kpis.result.kind === "noCost",
    of: `em ${name}`,
    partialDays: false,
    quality,
    resultHref: resultAddress(figures.month.period, addressDay),
    until: (read) => `Até ${read.date.replace("1 a ", "")}`,
  };
}

function periodModel(
  source: PeriodSource,
  addressDay = source.today
): MonthModel {
  const { comparison, salesComparison, summary, today } = source;
  const { cards, quality } = summary;
  const kpis = resultKpis({
    cards,
    daily: summary.daily ?? NO_DAYS,
    period: summary.period,
    previous: comparison,
    previousSales: salesComparison,
    quality,
    today,
  });
  const unit = kpis.monthly ? "mês" : "dia";
  return {
    cards,
    kpis,
    labels: {
      result: `Resultado estimado, acumulado por ${unit}`,
      sales: `Vendas do período, acumulado por ${unit}`,
      ticket: `Ticket médio, por ${unit} do período`,
    },
    noCost: cogsCoverageOf(quality) === "none",
    of: kpis.month ? `em ${kpis.month}` : "do período",
    partialDays: kpis.result.kind === "incomplete",
    quality,
    resultHref: resultAddress(summary.period, addressDay),
    until: (_read, index) =>
      untilText(
        kpis.days[
          Math.min(index ?? kpis.days.length - 1, kpis.days.length - 1)
        ],
        today
      ),
  };
}

/** The (i) of a tile with a sparkline says what the line is. */
const withLine = (drawn: boolean, help: string, window: string) =>
  drawn ? withAside(help, window) : help;

/** The ticket has a sparkline only when it has a value at rest: with a "—" the drawing would say there is data. */
const hasTicket = (drawn: boolean, kpis: MonthModel["kpis"]) =>
  drawn && kpis.read(null).ticket.value !== null;

const hasResultSpark = (
  drawn: boolean,
  noCost: boolean,
  kpis: MonthModel["kpis"]
) => drawn && !noCost && Boolean(kpis.series.result);

function MonthTiles({
  clear,
  index,
  model,
  setIndex,
  still,
}: {
  clear: () => void;
  index: number | null;
  model: MonthModel;
  setIndex: (index: number | null) => void;
  still: boolean;
}) {
  const [hidden] = useHiddenValues();
  const { cards, kpis, noCost, quality } = model;
  const last = kpis.days.length - 1;
  const read = kpis.read(index);
  const until = model.until(read.sales, index);
  const date = index === null ? undefined : until;
  const { range, resultSpark, spark } = kpiStripParts({
    clear,
    hidden,
    index,
    last,
    onIndex: setIndex,
    still,
    until,
  });
  // a month with no sale says so; a copy kept before the series existed has the totals only, nothing drawn
  const noSale = cards.salesCount === 0;
  const drawn = !noSale && kpis.days.length > 0;
  const ticketDrawn = hasTicket(drawn, kpis);
  // the line is red when the result up to today is below zero: its color does not change while a day is read
  const resultNegative = (kpis.read(null).result.value ?? "")
    .trim()
    .startsWith("-");
  const incomplete =
    noCost || isIncompleteEstimate(quality) || model.partialDays;
  const missing = kpis.result.kind === "incomplete" ? kpis.result : null;
  const showsResultSpark = hasResultSpark(drawn, noCost, kpis);
  return (
    <>
      <KpiTile
        action={
          noSale ? <TextLink href="/sales">Fazer uma venda</TextLink> : null
        }
        chip={chipOf(read.sales)}
        date={date}
        entity="sales"
        help={{
          about: `Vendas ${model.of}`,
          text: withLine(drawn, read.sales.help, CUMULATIVE_LINE_WINDOW),
        }}
        id="home-month"
        pairs
        strip
        note={read.sales.count}
        {...(drawn
          ? {
              range: range(read.sales, model.labels.sales),
              spark: spark(kpis.series.sales, "var(--chart-sales)", "zero"),
            }
          : {})}
        title={`Vendas ${model.of}`}
        value={
          <HeroValue amount={read.sales.value} reading={index !== null} tile />
        }
      />
      <KpiTile
        chip={noCost ? undefined : chipOf(read.result)}
        date={date}
        entity="result"
        help={{
          about: ESTIMATED_RESULT_LABEL,
          text: withLine(
            showsResultSpark,
            read.result.help,
            CUMULATIVE_LINE_WINDOW
          ),
        }}
        id="home-result"
        pairs
        strip
        warning={incomplete ? <IncompleteSign /> : null}
        warningDetail={
          incomplete ? incompleteDetail({ missing, noCost }) : null
        }
        {...(showsResultSpark && kpis.series.result
          ? {
              range: range(read.result, model.labels.result),
              spark: resultSpark(kpis.series.result, resultNegative),
            }
          : {})}
        title={
          <a
            className="focus-ring touch:flex touch:min-h-11 touch:items-center rounded-sm after:absolute after:inset-0 after:rounded-xl hover:underline hover:decoration-input hover:underline-offset-4 touch:focus-visible:-outline-offset-3"
            href={model.resultHref}
          >
            {ESTIMATED_RESULT_LABEL}
          </a>
        }
        value={
          <HeroValue
            amount={noCost ? null : read.result.value}
            reading={index !== null}
            tile
          />
        }
      />
      <KpiTile
        chip={chipOf(read.ticket)}
        date={date}
        entity="ticket"
        help={{
          about: TICKET_TITLE,
          text: withLine(ticketDrawn, read.ticket.help, TICKET_LINE_WINDOW),
        }}
        id="home-ticket"
        pairs
        strip
        note={read.ticket.count || null}
        {...(ticketDrawn
          ? {
              range: range(read.ticket, model.labels.ticket),
              spark: spark(kpis.series.ticket, "var(--chart-ticket)", "range"),
            }
          : {})}
        title={TICKET_TITLE}
        value={
          <HeroValue amount={read.ticket.value} reading={index !== null} tile />
        }
      />
    </>
  );
}

function PeriodTilesSkeleton() {
  return (
    <>
      <KpiTileSkeleton pairs strip />
      <KpiTileSkeleton pairs strip />
      <KpiTileSkeleton pairs strip />
    </>
  );
}

/** What the three tiles of the month show: the month of the figures, or the period chosen (loading, failed, read). */
export type MonthPart =
  | { kind: "figures" }
  | { kind: "loading" }
  | { error: React.ReactNode; kind: "error" }
  | { kind: "period"; source: PeriodSource };

/** Which period the tiles show: what is read apart from the reading of a day, which starts over when it changes. */
function partKey(month: MonthPart): string {
  if (month.kind !== "period") {
    return month.kind;
  }
  const { from, to } = month.source.summary.period;
  return `${from}/${to}`;
}

function monthSource(month: MonthPart, own: MonthSource): MonthSource | null {
  if (month.kind === "period") {
    return month.source;
  }
  return month.kind === "figures" ? own : null;
}

function MonthGroup({
  addressDay,
  month,
  own,
  still,
}: {
  addressDay: string | undefined;
  month: MonthPart;
  own: MonthSource;
  still: boolean;
}) {
  const source = monthSource(month, own);
  const model = useMemo<MonthModel | null>(() => {
    if (source === null) {
      return null;
    }
    return source.kind === "month"
      ? monthModel(source.figures, addressDay)
      : periodModel(source, addressDay);
  }, [addressDay, source]);
  const [index, setIndex, clear] = useReading();
  const key = partKey(month);
  const [shown, setShown] = useState(key);
  if (shown !== key) {
    setShown(key);
    clear();
  }
  return <>{monthBody(month, model, { clear, index, key, setIndex, still })}</>;
}

function monthBody(
  month: MonthPart,
  model: MonthModel | null,
  reading: {
    clear: () => void;
    index: number | null;
    key: string;
    setIndex: (index: number | null) => void;
    still: boolean;
  }
) {
  if (month.kind === "loading") {
    return (
      <>
        <span className="sr-only" role="status">
          Carregando o período…
        </span>
        <PeriodTilesSkeleton />
      </>
    );
  }
  if (month.kind === "error") {
    return (
      <div className="xl:col-span-3" data-kpi-error="">
        {month.error}
      </div>
    );
  }
  if (model === null) {
    return null;
  }
  const { key, ...rest } = reading;
  return <MonthTiles key={key} model={model} {...rest} />;
}

export function KpiCards({
  addressDay,
  figures,
  month = { kind: "figures" },
  todaySales,
  todayShown = true,
}: {
  /** The store's day now, for the address of the Resultado on a chosen period or on a copy of the device; the day of the read when absent. */
  addressDay?: string | undefined;
  figures: HomeFigures;
  month?: MonthPart;
  /** Absent over a copy of the device: `Vendas hoje` leads nowhere. */
  todaySales?: TodaySales | undefined;
  /** False when the figures are a copy of another day of the store (or have no series): never yesterday's as today's. */
  todayShown?: boolean;
}) {
  const still = useIsMobile();
  const own = useMemo<MonthSource>(
    () => ({ figures, kind: "month" }),
    [figures]
  );
  return (
    <div className={KPI_STRIP_PAIRS} data-kpi-row="">
      {todayShown ? (
        <TodayTile figures={figures} sales={todaySales} still={still} />
      ) : (
        <KpiTile
          entity="sales"
          help={TODAY_HELP}
          id="home-today"
          pairs
          strip
          title={TODAY_TITLE}
          value={
            <HeroValue amount={null} emptyText="Sem números de hoje" tile />
          }
        />
      )}
      <MonthGroup
        addressDay={addressDay}
        month={month}
        own={own}
        still={still}
      />
    </div>
  );
}

export const NO_CONNECTION_NOTE = "Sem conexão";

/**
 * The four tiles without a connection and without a copy on the device (§ 7.4): in their places and with the height
 * of a tile without the cost warning, each with its name, "—" (an unknown value is never a zero) and "Sem conexão".
 */
export function NoFiguresCards({ today }: { today: string }) {
  const name = monthTitle(today).toLowerCase();
  return (
    <div className={KPI_STRIP_PAIRS} data-kpi-row="">
      <KpiTile
        entity="sales"
        help={TODAY_HELP}
        id="home-today"
        note={NO_CONNECTION_NOTE}
        pairs
        strip
        title={TODAY_TITLE}
        value={<HeroValue amount={null} />}
      />
      <KpiTile
        entity="sales"
        id="home-month"
        note={NO_CONNECTION_NOTE}
        pairs
        strip
        title={`Vendas em ${name}`}
        value={<HeroValue amount={null} />}
      />
      <KpiTile
        entity="result"
        id="home-result"
        note={NO_CONNECTION_NOTE}
        pairs
        strip
        title={ESTIMATED_RESULT_LABEL}
        value={<HeroValue amount={null} />}
      />
      <KpiTile
        entity="ticket"
        id="home-ticket"
        note={NO_CONNECTION_NOTE}
        pairs
        strip
        title={TICKET_TITLE}
        value={<HeroValue amount={null} />}
      />
    </div>
  );
}

/**
 * The four tiles while the figures are read: the shape of `KpiCards`, each with the rows it has with figures, so the
 * tiles that come take the same places.
 */
export function KpiCardsSkeleton() {
  return (
    <div className={KPI_STRIP_PAIRS} data-kpi-row="">
      <KpiTileSkeleton pairs strip />
      <PeriodTilesSkeleton />
    </div>
  );
}
