import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultChain } from "./result-chain";

const NAME = "Despesas do período (sem venda)";
const NOTE = "Não inclui 3 itens sem custo conhecido.";
const FOOTER =
  "Despesas do período são as que não vêm de uma venda, contadas no mês a que pertencem. O resultado é uma estimativa. Não é lucro líquido nem caixa.";

const CHAIN = {
  anticipationFees: "0.00",
  cogs: "400.00",
  commercialSurcharges: "0.00",
  contributionMargin: "850.00",
  discounts: "50.00",
  estimatedOperatingResult: "700.00",
  grossProfit: "850.00",
  grossSales: "1350.00",
  linkedExpenses: "0.00",
  netSales: "1250.00",
  operatingExpenses: "150.00",
  processingFees: "0.00",
  returns: "50.00",
} as StoredPeriodSummary["chain"];

const SUMMARY = {
  cards: {} as StoredPeriodSummary["cards"],
  chain: CHAIN,
  daily: [],
  generatedAt: "2026-10-25T15:00:00.000Z",
  period: { from: "2026-10-01", to: "2026-10-31" },
  quality: {
    anticipationFeesUnknown: 0,
    itemLines: 25,
    itemLinesWithUnknownCost: 3,
    level: "complete",
    linkedExpenses: 0,
    missing: [],
    operatingExpenses: 0,
    processingFeesUnknown: 0,
    salesCount: 25,
  },
} as unknown as StoredPeriodSummary;

const markup = renderToStaticMarkup(
  <ResultChain canCreateExpense={false} summary={SUMMARY} />
);

const WHITE_SPACE = /\s+/;

/** The text of the markup: what sits outside the tags, with runs of white space as one space. */
function visibleText(html: string): string {
  let text = "";
  let inTag = false;
  for (const char of html) {
    if (char === "<") {
      inTag = true;
    } else if (char === ">") {
      inTag = false;
    } else if (!inTag) {
      text += char;
    }
  }
  return text.split(WHITE_SPACE).join(" ");
}

const SPOKEN_SIGN = /<span class="sr-only">[^<]*<\/span>/g;
const OPENING_TAG = /<(?:span|p) class="([^"]*)"[^>]*>$/;

/** The classes of the element that holds `text` at its start, ignoring the sign read aloud that precedes a name. */
function classesOfBlockStartingWith(text: string): string[] {
  const readable = markup.replace(SPOKEN_SIGN, "");
  const at = readable.indexOf(text);
  expect(at).toBeGreaterThan(-1);
  const match = OPENING_TAG.exec(readable.slice(0, at));
  expect(match).not.toBeNull();
  return (match?.[1] ?? "").split(" ");
}

describe("the block that explains the result breaks lines without a lone word", () => {
  it("balances the name of a line, the note of a line and the footer, with their text as it was", () => {
    expect(classesOfBlockStartingWith(NAME)).toContain("text-pretty");
    expect(classesOfBlockStartingWith(NOTE)).toContain("text-pretty");
    expect(classesOfBlockStartingWith(FOOTER)).toContain("text-pretty");
    const text = visibleText(markup);
    expect(text).toContain(NAME);
    expect(text).toContain(NOTE);
    expect(text).toContain(FOOTER);
  });
});
