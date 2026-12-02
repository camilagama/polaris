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
    methods: ["card", "pix_automatic"],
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
  usage: { goals: 4, images: 12, variants: 26 },
};

const HEADLINE = { badge: null, support: null, title: "Plano Free" };

function render(plan: BillingPlanView = PLAN): string {
  return renderToStaticMarkup(<PlanCard headline={HEADLINE} plan={plan} />);
}

const PARAGRAPHS = /<p class="[^"]*">(.*?)<\/p>/g;
const CLASSES = /<(?:div|p)\b[^>]*?\bclass="([^"]*)"/g;
const BOX_CLASS = /\b(border|ring|shadow|rounded-lg|uppercase)\b/;
const PROGRESS_LABELS = /role="progressbar"[^>]*aria-label="([^"]*)"/g;

function progressNames(html: string): string[] {
  return [...html.matchAll(PROGRESS_LABELS)].map((found) => found[1] ?? "");
}

const USE_PARAGRAPHS = /<p class="[^"]*sm:col-start-3[^"]*">(.*?)<\/p>/g;
const FIGURE_MARK = /data-figure=""/g;
const BADGE_AND_AFTER = /<span data-slot="badge".*$/;
const TEXT_BETWEEN_TAGS = />([^<]*)</g;
const UNDOTTED_USE = />1280</;

function usageLines(html: string): { figures: number; text: string }[] {
  return [...html.matchAll(USE_PARAGRAPHS)].map((found) => {
    const use = (found[1] ?? "").replace(BADGE_AND_AFTER, "");
    return {
      figures: (use.match(FIGURE_MARK) ?? []).length,
      text: [...use.matchAll(TEXT_BETWEEN_TAGS)]
        .map((part) => part[1] ?? "")
        .join(""),
    };
  });
}

describe("the three usage lines of the Assinatura", () => {
  it("keep the numbers and the accessible name of each bar", () => {
    const html = render();
    expect(progressNames(html)).toEqual([
      "Variantes: 26 de 50",
      "Imagens: 12 de 50",
      "Metas em andamento: 4 de 3, acima do limite",
    ]);
    const rows = [...html.matchAll(PARAGRAPHS)].map((found) => found[1] ?? "");
    expect(rows.some((row) => row === "Variantes")).toBe(true);
    expect(rows.some((row) => row === "Imagens")).toBe(true);
    expect(rows.some((row) => row === "Metas em andamento")).toBe(true);
    expect(usageLines(html)[0]).toEqual({ figures: 0, text: "26 de 50" });
    expect(usageLines(html)[1]).toEqual({ figures: 0, text: "12 de 50" });
    expect(usageLines(html)[2]).toEqual({ figures: 0, text: "4 de 3" });
    expect(html).toContain(">acima do limite</span>");
  });

  it("write a four-digit use with the dot, in the text and in the name of the bar, with numeric value and max", () => {
    const html = render({
      ...PLAN,
      limits: { goals: 3, images: 5000, variants: 2000 },
      usage: { goals: 1, images: 12, variants: 1280 },
    });
    expect(progressNames(html)[0]).toBe("Variantes: 1.280 de 2.000");
    expect(usageLines(html)[0]).toEqual({ figures: 0, text: "1.280 de 2.000" });
    expect(usageLines(html)[1]).toEqual({ figures: 0, text: "12 de 5.000" });
    expect(html).toContain('aria-valuenow="1280"');
    expect(html).toContain('aria-valuemax="2000"');
    expect(html).not.toContain("1280 de");
    expect(html).not.toMatch(UNDOTTED_USE);
  });

  it("have no box of their own: no border, no ring, no rounded block, no capital letters", () => {
    const html = render();
    const start = html.indexOf("data-usage-lines");
    const end = html.indexOf("O que a sua loja", start);
    const classes = [...html.slice(start, end).matchAll(CLASSES)].map(
      (found) => found[1] ?? ""
    );
    expect(classes.length).toBeGreaterThanOrEqual(9);
    for (const value of classes) {
      expect(value).not.toMatch(BOX_CLASS);
    }
  });

  it("read the label, then the number, then the bar", () => {
    const html = render();
    const label = html.indexOf(">Variantes<");
    const number = html.indexOf(">26<");
    const bar = html.indexOf("Variantes: 26 de 50");
    expect(label).toBeGreaterThan(-1);
    expect(label).toBeLessThan(number);
    expect(number).toBeLessThan(bar);
  });

  it("draw only the number, with no bar, for a limit that does not exist", () => {
    const html = render({ ...PLAN, limits: { ...PLAN.limits, goals: null } });
    expect(progressNames(html)).toHaveLength(2);
    expect(html).toContain(">Metas em andamento<");
    expect(usageLines(html)[2]).toEqual({ figures: 0, text: "4" });
  });
});

describe("the Pagamento block of the Assinatura", () => {
  it("writes the label of each payment line at 13 px, muted, never at 12 px", () => {
    const html = render({
      ...PLAN,
      method: "card",
      nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
      state: "active",
    });
    const classes = [...html.matchAll(/<dt class="([^"]*)">/g)].map((found) =>
      (found[1] ?? "").split(" ")
    );
    expect(classes.length).toBeGreaterThan(0);
    for (const names of classes) {
      expect(names).toEqual(
        expect.arrayContaining(["text-muted-foreground", "text-support"])
      );
      expect(names).not.toContain("text-xs");
    }
  });
});
