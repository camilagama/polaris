// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeriodChain, PeriodQuality } from "./dashboard-model";
import { PartsBar, PartsBarSkeleton } from "./parts-bar";

/**
 * The legend of "Para onde vão os custos" in the states beside the usual one: a part that is zero, the values hidden,
 * no cost of the goods known and the block while the figures are read.
 */

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

beforeEach(() => {
  state.hidden = false;
});

afterEach(cleanup);

const FOOTNOTE = /O que falta está no aviso/;

const chain: PeriodChain = {
  anticipationFees: "0.00",
  cogs: "75.00",
  commercialSurcharges: "0.00",
  contributionMargin: "0.00",
  discounts: "0.00",
  estimatedOperatingResult: "0.00",
  grossProfit: "0.00",
  grossSales: "0.00",
  linkedExpenses: "0.00",
  netSales: "0.00",
  operatingExpenses: "25.00",
  processingFees: "0.00",
  returns: "0.00",
};

function quality(itemLinesWithUnknownCost: number): PeriodQuality {
  return {
    anticipationFeesUnknown: 0,
    itemLines: 25,
    itemLinesWithUnknownCost,
    level: itemLinesWithUnknownCost > 0 ? "partial" : "complete",
    linkedExpenses: 0,
    missing: itemLinesWithUnknownCost > 0 ? ["unknown_cost"] : [],
    operatingExpenses: 1,
    processingFeesUnknown: 0,
    salesCount: 25,
  };
}

const row = (name: string) => {
  const found = screen
    .getAllByRole("listitem")
    .find((item) => within(item).queryByText(name));
  if (!found) {
    throw new Error(`no row ${name}`);
  }
  return found;
};

describe("a part that cost nothing", () => {
  it("says 0% beside R$ 0,00, as the others say their percent", () => {
    render(<PartsBar chain={chain} quality={quality(0)} />);

    expect(row("Taxas").textContent).toContain("R$ 0,00·0%");
  });
});

describe("the percent with the values hidden", () => {
  it("is not read by the screen reader: the value beside it already says it is hidden", () => {
    state.hidden = true;
    render(<PartsBar chain={chain} quality={quality(0)} />);

    const percent = within(row("Mercadorias")).getByText("••%");

    expect(percent.closest('[aria-hidden="true"]')).not.toBeNull();
  });
});

describe("no cost of the goods known", () => {
  it("has no footnote for an asterisk that no part carries", () => {
    render(
      <PartsBar chain={{ ...chain, cogs: "0.00" }} quality={quality(25)} />
    );

    expect(screen.queryByText("*")).toBeNull();
    expect(screen.queryByText(FOOTNOTE)).toBeNull();
  });
});

describe("the block while the figures are read", () => {
  it("has the three rows the legend will have", () => {
    const loading = render(<PartsBarSkeleton />);
    const names = [...loading.container.querySelectorAll("li")].map(
      (item) => item.textContent
    );

    expect(names).toEqual(["Mercadorias", "Taxas", "Despesas"]);
  });
});
