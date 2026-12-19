import type { BillingPlanView } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanCard } from "./subscription-parts";

const PLAN: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card"],
    prices: [
      { amount: "24.90", cycleMonths: 1 },
      { amount: "249.00", cycleMonths: 12 },
    ],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: true,
  usage: { goals: 3, images: 12, variants: 26 },
};

const HEADLINE = { badge: null, support: null, title: "Plano Free" };

const USAGE_ROW = /<div class="([^"]*)"><p class="[^"]*sm:col-start-1/g;
const USE_CELL = /<p class="([^"]*sm:col-start-3[^"]*)">/g;
const BAR = /<div[^>]*role="progressbar"[^>]*class="([^"]*)"/g;

function classesOf(pattern: RegExp, html: string): string[][] {
  return [...html.matchAll(pattern)].map((found) =>
    (found[1] ?? "").split(" ")
  );
}

describe("the label of each usage line of the Assinatura", () => {
  const html = renderToStaticMarkup(
    <PlanCard headline={HEADLINE} plan={PLAN} />
  );

  it("sits in a wrapping row, so only the right cell yields and the label is never squeezed to its longest word", () => {
    const rows = classesOf(USAGE_ROW, html);
    expect(rows).toHaveLength(3);
    for (const classes of rows) {
      expect(classes).toEqual(
        expect.arrayContaining(["flex", "flex-wrap", "sm:grid"])
      );
      expect(classes.filter((name) => name.startsWith("grid-cols-"))).toEqual(
        []
      );
      expect(classes).toContain(
        "sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_9rem]"
      );
    }
  });

  it("has a right cell that goes whole to the line below, at the right edge", () => {
    const cells = classesOf(USE_CELL, html);
    expect(cells).toHaveLength(3);
    for (const classes of cells) {
      expect(classes).toEqual(
        expect.arrayContaining(["ml-auto", "sm:ml-0", "sm:col-start-3"])
      );
    }
  });

  it("keeps the bar on a line of its own below 640 px", () => {
    const bars = classesOf(BAR, html);
    expect(bars.length).toBeGreaterThan(0);
    for (const classes of bars) {
      expect(classes).toContain("basis-full");
    }
  });
});
