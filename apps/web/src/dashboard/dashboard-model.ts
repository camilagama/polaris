import type { PeriodSummaryReadModel } from "@polaris/contracts";
import {
  calendarDayInTimezone,
  type ClockParts,
  clockPartsInTimezone,
} from "../lib/dates";
import { pluralWord, quantityText } from "../lib/count-text";
import {
  formatBrlAmount,
  formatInstant,
  formatQuantity,
  MINUS_SIGN,
} from "../lib/format";
import {
  cogsCoverageOf,
  type StoredQuality,
} from "../lib/period-summary-cache";

/**
 * Pure helpers of the period result screen: text for the figures the server
 * computed, how complete the estimate is and the chain from gross sales to the
 * estimated result. Money stays exact decimal text; nothing is recomputed here.
 */

/** The quality as the screen reads it: a copy kept on the device may have no `cogsCoverage` (`cogsCoverageOf`). */
export type PeriodQuality = StoredQuality;
export type PeriodChain = PeriodSummaryReadModel["chain"];

/** Shown where a figure does not exist (a margin without sales, say). */
export const EMPTY_VALUE = "—";

const percentTextPattern = /^(-?)(\d+)(?:\.(\d+))?$/;

/** A percent text with two places ("72.50") as "72,50%", or the dash for no value; a negative one starts with "−" (U+2212), the sign of the amounts beside it. */
export function formatPercentOrDash(value: string | null): string {
  if (value === null) {
    return EMPTY_VALUE;
  }
  const match = percentTextPattern.exec(value.trim());
  if (!match) {
    return value;
  }
  const sign = match[1] ? MINUS_SIGN : "";
  const whole = formatQuantity(Number(match[2] ?? "0"));
  const fraction = (match[3] ?? "").padEnd(2, "0");
  return `${sign}${whole},${fraction}%`;
}

/** The server's read time (`generatedAt`) as dd/mm/aaaa and HH:mm in the organization's zone. */
function readClock(generatedAt: string, timezone: string | null): ClockParts {
  const instant = new Date(generatedAt);
  return Number.isNaN(instant.getTime())
    ? { date: EMPTY_VALUE, time: EMPTY_VALUE }
    : clockPartsInTimezone(instant, timezone);
}

/**
 * When the server read the figures on screen, to follow "Atualizado": "às 12:30" on the store's day, and with the day
 * ("em 13/10/2026 às 23:05") when `today` (the store's day on the device's clock) is another one, so the hour alone
 * never passes an old read for a fresh one. Null for a time that cannot be read.
 */
export function formatUpdatedAt(
  generatedAt: string,
  timezone: string | null,
  today: string
): string | null {
  const instant = new Date(generatedAt);
  if (Number.isNaN(instant.getTime())) {
    return null;
  }
  const { date, time } = readClock(generatedAt, timezone);
  return calendarDayInTimezone(instant, timezone) === today
    ? `às ${time}`
    : `em ${date} às ${time}`;
}

/** "Último resultado confirmado: 14/10/2026, 12:30": the line beside the month when the figures are the device's copy. */
export function formatLastConfirmed(
  generatedAt: string,
  timezone: string | null
): string {
  const when = Number.isNaN(new Date(generatedAt).getTime())
    ? EMPTY_VALUE
    : formatInstant(generatedAt, timezone);
  return `Último resultado confirmado: ${when}`;
}

/**
 * What the screen says, under the title "Sem contato com o Polaris." (the server may be out, not only the network), when the figures come from the device's copy
 * of the last confirmed result.
 */
export function offlineCopyNotice(
  generatedAt: string,
  timezone: string | null,
  waitingChanges: number
): { pending: string | null; summary: string } {
  const { date, time } = readClock(generatedAt, timezone);
  return {
    pending:
      waitingChanges > 0
        ? `Há ${quantityText(waitingChanges, "alteração guardada", "alterações guardadas")} neste aparelho que ainda não ${pluralWord(waitingChanges, "entra", "entram")} no resultado.`
        : null,
    summary: `Mostrando o último resultado confirmado, de ${date} às ${time}. Vendas e despesas feitas depois, ou ainda não enviadas deste aparelho, não estão nestes números.`,
  };
}

/** The sale is in the totals (its revenue counts); only its unknown fee is left out of the calculation. */
function feeLeftOut(count: number): string {
  return count === 1
    ? "a venda entra nos totais, mas a taxa dela ficou fora do cálculo."
    : "as vendas entram nos totais, mas as taxas delas ficaram fora do cálculo.";
}

function missingMessage(
  code: PeriodQuality["missing"][number],
  quality: PeriodQuality
): string {
  switch (code) {
    case "no_sales":
      return "Sem vendas neste período.";
    case "unknown_cost": {
      const count = quality.itemLinesWithUnknownCost;
      return `${quantityText(count, "linha de item vendido sem custo conhecido", "linhas de itens vendidos sem custo conhecido")}: o custo ${pluralWord(count, "dela", "delas")} não entrou no CMV.`;
    }
    case "unknown_processing_fee": {
      const count = quality.processingFeesUnknown;
      return `${quantityText(count, "venda sem taxa de processamento conhecida", "vendas sem taxa de processamento conhecida")}: ${feeLeftOut(count)}`;
    }
    case "unknown_anticipation_fee": {
      const count = quality.anticipationFeesUnknown;
      return `${quantityText(count, "venda com antecipação sem taxa conhecida", "vendas com antecipação sem taxa conhecida")}: ${feeLeftOut(count)}`;
    }
    default:
      return "Nenhuma despesa registrada neste período: o resultado pode estar acima do real.";
  }
}

/** One plain sentence for each input the server reports as missing, in the server's order. */
export function qualityMessages(quality: PeriodQuality): string[] {
  return quality.missing.map((code) => missingMessage(code, quality));
}

/**
 * The warning in one line: what is missing, with the numbers, and nothing of the "why" (that is the list behind
 * "Ver o que falta"). Null when the estimate is complete or has nothing countable to say.
 */
export function qualitySummary(quality: PeriodQuality): string | null {
  const parts: string[] = [];
  for (const code of quality.missing) {
    const part = summaryPart(code, quality);
    if (part) {
      parts.push(part);
    }
  }
  if (parts.length === 0) {
    return null;
  }
  const last = parts.pop();
  const joined = parts.length > 0 ? `${parts.join(", ")} e ${last}` : last;
  return `Estimativa incompleta: ${joined}.`;
}

function summaryPart(
  code: PeriodQuality["missing"][number],
  quality: PeriodQuality
): string | null {
  switch (code) {
    case "unknown_cost": {
      const count = quality.itemLinesWithUnknownCost;
      return quantityText(count, "item sem custo", "itens sem custo");
    }
    case "unknown_processing_fee": {
      const count = quality.processingFeesUnknown;
      return quantityText(count, "venda sem taxa", "vendas sem taxa");
    }
    case "unknown_anticipation_fee": {
      const count = quality.anticipationFeesUnknown;
      return quantityText(
        count,
        "venda com antecipação sem taxa",
        "vendas com antecipação sem taxa"
      );
    }
    case "no_expenses":
      return "nenhuma despesa registrada";
    default:
      return null;
  }
}

type QualityTone = "complete" | "partial";

export interface QualityView {
  messages: string[];
  title: string;
  tone: QualityTone;
}

/**
 * What the quality banner says: complete is quiet, partial warns. A period with no data never gets here: the
 * screen says it with its own empty state (`dashboard-page.tsx`).
 */
export function qualityView(quality: PeriodQuality): QualityView {
  if (quality.level === "partial") {
    return {
      messages: qualityMessages(quality),
      title: "Estimativa incompleta",
      tone: "partial",
    };
  }
  return {
    messages:
      quality.salesCount === 0
        ? ["Sem vendas neste período: só as despesas entraram no resultado."]
        : [],
    title: "Dados completos para este período",
    tone: "complete",
  };
}

/** True when the result must not be read with more certainty than the data allows. */
export function isIncompleteEstimate(quality: PeriodQuality): boolean {
  return quality.level === "partial";
}

type ChainRowKind = "line" | "result" | "subtotal";

export interface ChainRow {
  id: keyof PeriodChain;
  kind: ChainRowKind;
  label: string;
  /** True for a negative exact amount, so a loss reads as one without relying on color. */
  negative: boolean;
  /** What was left out of this line because it was unknown, when anything was. */
  note: string | null;
  value: string;
}

/** What the subtotals from the CMV on say when no cost of the period is known: the dash, and why. */
const NO_KNOWN_COST_NOTE = "Sem custo conhecido no período.";

const FEE_UNKNOWN_ONE = "venda sem taxa conhecida";
const FEE_UNKNOWN_MANY = "vendas sem taxa conhecida";

/** What a card of the estimated result says when no cost of the goods is known (the Resultado and the Início). */
export const NO_KNOWN_COST_RESULT = "Sem custo informado: não dá para estimar.";

/** Said by the sales and ticket cards, and by the range control, when the day read has no sale yet in a period that has. */
export const NO_SALES_UNTIL_DAY = "Sem vendas";

/** The name of the sales metric on the Início and the Resultado, in table headers, legends, labels and titles. */
export const NET_SALES_LABEL = "Vendas líquidas";

/** The name of the result metric on the Início and the Resultado, in card titles and help buttons. */
export const ESTIMATED_RESULT_LABEL = "Resultado estimado";

/** Said by the sales and ticket cards when the period has no sale at all; the empty states (charts and ranking) say it with a full stop. */
export const NO_SALES_IN_PERIOD = "Sem vendas no período";

/** Said under the Ticket médio when the period has sales and the server sent no ticket: it does not deny the sales. */
export const TICKET_UNAVAILABLE = "Ticket indisponível agora";

/** The subtotals that follow from the cost of goods: with no cost known they are the sales, not an estimate. */
const COST_SUBTOTALS: ReadonlySet<keyof PeriodChain> = new Set([
  "grossProfit",
  "contributionMargin",
  "estimatedOperatingResult",
]);

/** What the CMV says when no cost of the goods is known: the dash, and that none of the items sold has a cost. */
function noKnownCostCogsNote(itemLines: number): string {
  return itemLines === 1
    ? "O item vendido não tem custo conhecido."
    : `Nenhum dos ${formatQuantity(itemLines)} itens vendidos tem custo conhecido.`;
}

interface ChainLine {
  id: keyof PeriodChain;
  kind: ChainRowKind;
  label: string;
}

/** The chain in the order it is read: each "=" row follows from the rows above it. */
const CHAIN_LINES: readonly ChainLine[] = [
  { id: "grossSales", kind: "line", label: "Vendas brutas" },
  { id: "discounts", kind: "line", label: "(−) Descontos" },
  { id: "returns", kind: "line", label: "(−) Devoluções" },
  { id: "netSales", kind: "subtotal", label: "(=) Vendas líquidas" },
  {
    id: "cogs",
    kind: "line",
    label: "(−) Custo das mercadorias vendidas (CMV)",
  },
  { id: "grossProfit", kind: "subtotal", label: "(=) Lucro bruto" },
  { id: "commercialSurcharges", kind: "line", label: "(+) Acréscimos e frete" },
  {
    id: "processingFees",
    kind: "line",
    label: "(−) Taxas de processamento",
  },
  {
    id: "anticipationFees",
    kind: "line",
    label: "(−) Taxas de antecipação",
  },
  {
    id: "linkedExpenses",
    kind: "line",
    label: "(−) Despesas ligadas à venda",
  },
  {
    id: "contributionMargin",
    kind: "subtotal",
    label: "(=) Margem de contribuição",
  },
  {
    id: "operatingExpenses",
    kind: "line",
    label: "(−) Despesas do período (sem venda)",
  },
  {
    id: "estimatedOperatingResult",
    kind: "result",
    label: "(=) Resultado operacional estimado",
  },
];

/**
 * The lines a period shows. No screen of the app links an expense to a sale: with none linked, their line would always be
 * zero, and the other expenses have nothing to be told apart from.
 */
export function chainLines(linkedExpenses: number): readonly ChainLine[] {
  if (linkedExpenses > 0) {
    return CHAIN_LINES;
  }
  return CHAIN_LINES.filter((line) => line.id !== "linkedExpenses").map(
    (line) =>
      line.id === "operatingExpenses"
        ? { ...line, label: "(−) Despesas do período" }
        : line
  );
}

function lineNote(
  id: keyof PeriodChain,
  quality: PeriodQuality
): string | null {
  if (id === "cogs" && quality.itemLinesWithUnknownCost > 0) {
    const count = quality.itemLinesWithUnknownCost;
    return `Não inclui ${quantityText(count, "item sem custo conhecido", "itens sem custo conhecido")}.`;
  }
  if (id === "processingFees" && quality.processingFeesUnknown > 0) {
    const count = quality.processingFeesUnknown;
    return `Não inclui ${quantityText(count, FEE_UNKNOWN_ONE, FEE_UNKNOWN_MANY)}.`;
  }
  if (id === "anticipationFees" && quality.anticipationFeesUnknown > 0) {
    const count = quality.anticipationFeesUnknown;
    return `Não inclui ${quantityText(count, FEE_UNKNOWN_ONE, FEE_UNKNOWN_MANY)}.`;
  }
  if (id === "operatingExpenses" && quality.operatingExpenses === 0) {
    return "Nenhuma despesa registrada.";
  }
  return null;
}

/**
 * The rows of "Como chegamos a este resultado", with the unknowns that were left out marked on their line. With no cost
 * of the goods known in the period (`cogsCoverageOf` is "none") the CMV and the subtotals from it on are a dash with
 * their note: the server's zero there is a lack of data and its subtotals are the sales; a partial cost stays as it is.
 */
export function chainRows(
  chain: PeriodChain,
  quality: PeriodQuality
): ChainRow[] {
  const noKnownCost = cogsCoverageOf(quality) === "none";
  return chainLines(quality.linkedExpenses).map((line) => {
    const amount = chain[line.id];
    if (noKnownCost && line.id === "cogs") {
      return {
        id: line.id,
        kind: line.kind,
        label: line.label,
        negative: false,
        note: noKnownCostCogsNote(quality.itemLines),
        value: EMPTY_VALUE,
      };
    }
    if (noKnownCost && COST_SUBTOTALS.has(line.id)) {
      return {
        id: line.id,
        kind: line.kind,
        label: line.label,
        negative: false,
        note: NO_KNOWN_COST_NOTE,
        value: EMPTY_VALUE,
      };
    }
    return {
      id: line.id,
      kind: line.kind,
      label: line.label,
      negative: amount.trim().startsWith("-"),
      note: lineNote(line.id, quality),
      value: formatBrlAmount(amount),
    };
  });
}
