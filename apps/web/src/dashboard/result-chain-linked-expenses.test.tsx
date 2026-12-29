// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultChain, ResultChainSkeleton } from "./result-chain";

const FOOTER_WITHOUT_LINKED =
  "Despesas do período contam no mês a que pertencem. O resultado é uma estimativa. Não é lucro líquido nem caixa.";
const FOOTER_WITH_LINKED =
  "Despesas do período são as que não vêm de uma venda, contadas no mês a que pertencem. O resultado é uma estimativa. Não é lucro líquido nem caixa.";

function summary(linkedExpenses: 0 | 1): StoredPeriodSummary {
  const linked = linkedExpenses === 1;
  return {
    cards: {} as StoredPeriodSummary["cards"],
    chain: {
      anticipationFees: "0.00",
      cogs: "400.00",
      commercialSurcharges: "0.00",
      contributionMargin: linked ? "848.00" : "850.00",
      discounts: "50.00",
      estimatedOperatingResult: linked ? "698.00" : "700.00",
      grossProfit: "850.00",
      grossSales: "1350.00",
      linkedExpenses: linked ? "2.00" : "0.00",
      netSales: "1250.00",
      operatingExpenses: "150.00",
      processingFees: "0.00",
      returns: "50.00",
    },
    daily: [],
    generatedAt: "2026-10-25T15:00:00.000Z",
    period: { from: "2026-10-01", to: "2026-10-31" },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 25,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses,
      missing: [],
      operatingExpenses: 1,
      processingFeesUnknown: 0,
      salesCount: 25,
    },
  } as unknown as StoredPeriodSummary;
}

/** Each line of the table as it reads: the name (with the sign said aloud) and the value. */
function lines(table: Element): string[] {
  return [...table.querySelectorAll("tbody tr")].map((line) =>
    [...line.children]
      .map((cell) => cell.textContent?.replaceAll(" ", " "))
      .join(" | ")
  );
}

const chain = (linkedExpenses: 0 | 1) =>
  render(
    <ResultChain canCreateExpense={false} summary={summary(linkedExpenses)} />
  );

afterEach(cleanup);

describe("the chain of a period with no expense linked to a sale", () => {
  it("has no line for them, names the others plainly and keeps the margin and the result", () => {
    chain(0);

    expect(lines(screen.getByRole("table"))).toEqual([
      "Vendas brutas | R$ 1.350,00",
      "−menos Descontos | R$ 50,00",
      "−menos Devoluções | R$ 50,00",
      "=igual a Vendas líquidas | R$ 1.250,00",
      "−menos Custo das mercadorias vendidas (CMV) | R$ 400,00",
      "=igual a Lucro bruto | R$ 850,00",
      "+mais Acréscimos e frete | R$ 0,00",
      "−menos Taxas de processamento | R$ 0,00",
      "−menos Taxas de antecipação | R$ 0,00",
      "=igual a Margem de contribuição | R$ 850,00",
      "−menos Despesas do período | R$ 150,00",
      "=igual a Resultado operacional estimado | R$ 700,00",
    ]);
    expect(screen.getByText(FOOTER_WITHOUT_LINKED)).toBeTruthy();
    expect(screen.queryByText(FOOTER_WITH_LINKED)).toBeNull();
  });
});

describe("the chain of a period with an expense linked to a sale", () => {
  it("shows its line, tells the other expenses apart from it and says so in the footer", () => {
    chain(1);

    const all = lines(screen.getByRole("table"));

    expect(all).toHaveLength(13);
    expect(all.slice(9)).toEqual([
      "−menos Despesas ligadas à venda | R$ 2,00",
      "=igual a Margem de contribuição | R$ 848,00",
      "−menos Despesas do período (sem venda) | R$ 150,00",
      "=igual a Resultado operacional estimado | R$ 698,00",
    ]);
    expect(screen.getByText(FOOTER_WITH_LINKED)).toBeTruthy();
    expect(screen.queryByText(FOOTER_WITHOUT_LINKED)).toBeNull();
  });
});

describe("the chain while the figures are read", () => {
  it("has the lines and the footer of a period with no linked expense, so none is added or removed when they come", () => {
    const read = render(<ResultChainSkeleton canCreateExpense={false} />);
    const skeleton = within(read.container);
    const names = [...read.container.querySelectorAll("tbody th")].map(
      (name) => name.textContent
    );

    expect(skeleton.getByText(FOOTER_WITHOUT_LINKED)).toBeTruthy();
    expect(names).toContain("−menos Despesas do período");
    expect(names.join()).not.toContain("ligadas à venda");
    cleanup();

    chain(0);

    expect(
      [...screen.getByRole("table").querySelectorAll("tbody th")].map(
        (name) => name.textContent
      )
    ).toEqual(names);
  });
});
