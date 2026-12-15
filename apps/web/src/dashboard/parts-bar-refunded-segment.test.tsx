import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PeriodChain, PeriodQuality } from "./dashboard-model";

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [false, () => undefined],
}));

const { PartsBar } = await import("./parts-bar");

/**
 * The bar of "Para onde vão os custos": a part that draws no width (a refunded one, here the goods) is taken out of the
 * bar, with the gap beside it; the parts that do draw one are never hidden.
 */

const chain: PeriodChain = {
  anticipationFees: "0.00",
  cogs: "-5.00",
  commercialSurcharges: "0.00",
  contributionMargin: "0.00",
  discounts: "0.00",
  estimatedOperatingResult: "0.00",
  grossProfit: "0.00",
  grossSales: "0.00",
  linkedExpenses: "0.00",
  netSales: "0.00",
  operatingExpenses: "11.00",
  processingFees: "7.00",
  returns: "0.00",
};

const quality: PeriodQuality = {
  anticipationFeesUnknown: 0,
  itemLines: 25,
  itemLinesWithUnknownCost: 0,
  level: "complete",
  linkedExpenses: 0,
  missing: [],
  operatingExpenses: 1,
  processingFeesUnknown: 0,
  salesCount: 25,
};

const SEGMENT = /<div class="([^"]*)" style="width:([\d.]+)%"><\/div>/g;

describe("the segments of the cost bar", () => {
  it("hides the segment of a refunded part and keeps the others", () => {
    const markup = renderToStaticMarkup(
      <PartsBar chain={chain} quality={quality} />
    );
    const segments = [...markup.matchAll(SEGMENT)].map((match) => ({
      hidden: (match[1] ?? "").split(" ").includes("hidden"),
      width: Number(match[2]),
    }));
    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual({ hidden: true, width: 0 });
    expect(segments[1]?.hidden).toBe(false);
    expect(segments[2]?.hidden).toBe(false);
  });
});
