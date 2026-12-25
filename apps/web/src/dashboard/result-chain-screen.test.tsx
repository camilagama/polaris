// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultChain, ResultChainSkeleton } from "./result-chain";

/**
 * "Como chegamos a este resultado" as it is seen and heard: the column of signs, the amounts behind "Esconder valores",
 * the dash of a line without a value, the named region and the card that holds the place while the figures are read.
 */

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

const TITLE = "Como chegamos a este resultado";
const CENTS = /\d,\d{2}/;

function summary(itemLinesWithUnknownCost = 0): StoredPeriodSummary {
  return {
    cards: {} as StoredPeriodSummary["cards"],
    chain: {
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
    },
    daily: [],
    generatedAt: "2026-10-25T15:00:00.000Z",
    period: { from: "2026-10-01", to: "2026-10-31" },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 25,
      itemLinesWithUnknownCost,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 25,
    },
  } as unknown as StoredPeriodSummary;
}

const header = (name: string) =>
  screen.getByRole("rowheader", { name: new RegExp(name) });

beforeEach(() => {
  hiddenValues.hidden = false;
});

afterEach(cleanup);

describe("the chain with its figures", () => {
  it("is a region named by its title", () => {
    render(<ResultChain canCreateExpense={false} summary={summary()} />);

    expect(screen.getByRole("region", { name: TITLE })).toBeTruthy();
  });

  it.each([
    ["Vendas brutas", ""],
    ["Descontos", "−"],
    ["Acréscimos e frete", "+"],
    ["Vendas líquidas", "="],
  ])("shows the sign of the line %s in front of its name", (name, sign) => {
    render(<ResultChain canCreateExpense={false} summary={summary()} />);

    const seen = header(name).querySelector("[data-chain-sign]");

    expect(seen?.textContent).toBe(sign);
    expect(seen?.nextElementSibling?.textContent).toContain(name);
  });

  it("writes no amount while the values are hidden", () => {
    hiddenValues.hidden = true;
    render(<ResultChain canCreateExpense={false} summary={summary()} />);

    const table = screen.getByRole("table");

    expect(screen.getByRole("region", { name: TITLE }).textContent).not.toMatch(
      CENTS
    );
    expect(
      within(table).getAllByText("valor escondido").length
    ).toBeGreaterThan(0);
  });

  it("hides the dash from the screen reader, which hears 'sem valor' instead", () => {
    render(<ResultChain canCreateExpense={false} summary={summary(25)} />);

    const dashes = screen.getAllByText("—");

    expect(dashes.length).toBeGreaterThan(0);
    for (const dash of dashes) {
      expect(dash.getAttribute("aria-hidden")).toBe("true");
    }
    expect(screen.getAllByText("sem valor")).toHaveLength(dashes.length);
  });
});

describe("the card while the figures are read", () => {
  it("holds the place of the split of the costs", () => {
    render(<ResultChainSkeleton canCreateExpense={false} />);

    expect(screen.getByText("Para onde vão os custos")).toBeTruthy();
  });

  it("writes no dash and no 'sem valor' where the figures will be", () => {
    const { container } = render(
      <ResultChainSkeleton canCreateExpense={false} />
    );

    expect(container.textContent).toContain("Vendas brutas");
    expect(container.textContent).not.toContain("sem valor");
    expect(container.textContent).not.toContain("—");
  });

  it("is not read by the screen reader and has nothing to press", () => {
    const { container } = render(<ResultChainSkeleton canCreateExpense />);

    expect(screen.queryByRole("table")).toBeNull();
    expect(container.querySelectorAll("a, button")).toHaveLength(0);
  });
});
