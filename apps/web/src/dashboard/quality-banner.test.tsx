import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PeriodQuality } from "./dashboard-model";
import { QualityBanner } from "./quality-banner";

const TRIGGER_TAG = /<button[^>]*data-slot="collapsible-trigger"[^>]*>/;
const GAP_Y_CLASS = /^gap-y-(\d+(?:\.\d+)?)$/;
const MARGIN_Y_CLASS = /^-my-(\d+(?:\.\d+)?)$/;
const TOUCH_MARGIN_Y_CLASS = /^touch:-my-(\d+(?:\.\d+)?)$/;
const FOCUS_RING_PX = 5;
const ROW_TAG = /<p class="flex[^>]*>/;
const CLASS_ATTRIBUTE = /class="([^"]*)"/;

function classesOf(tag: string): string[] {
  return (tag.match(CLASS_ATTRIBUTE)?.[1] ?? "").split(" ");
}

function unitsOf(classes: string[], pattern: RegExp): number {
  for (const name of classes) {
    const match = name.match(pattern);
    if (match) {
      return Number(match[1]);
    }
  }
  return 0;
}

const partial: PeriodQuality = {
  anticipationFeesUnknown: 0,
  itemLines: 300,
  itemLinesWithUnknownCost: 262,
  level: "partial",
  linkedExpenses: 0,
  missing: ["unknown_cost", "unknown_processing_fee"],
  operatingExpenses: 3,
  processingFeesUnknown: 1272,
  salesCount: 1300,
};

describe("QualityBanner", () => {
  it("a partial estimate is one line with the counts and the way to the list, never hidden", () => {
    const html = renderToStaticMarkup(<QualityBanner quality={partial} />);
    expect(html).toContain('aria-label="Qualidade dos dados"');
    expect(html).toContain(
      "Estimativa incompleta: 262 itens sem custo e 1.272 vendas sem taxa."
    );
    expect(html).toContain("Ver o que falta");
    expect(html).not.toContain("<h");
  });

  it("keeps the reasons and the rule of the unknown in the page, behind the button", () => {
    const html = renderToStaticMarkup(<QualityBanner quality={partial} />);
    expect(html).toContain(
      "262 linhas de itens vendidos sem custo conhecido: o custo delas não entrou no CMV."
    );
    expect(html).toContain("1.272 vendas sem taxa de processamento conhecida");
    expect(html).toContain(
      "O que não é conhecido fica de fora das contas, nunca entra como zero."
    );
  });

  it("the open button keeps no fill, because its negative margin would paint over the line above", () => {
    const html = renderToStaticMarkup(<QualityBanner quality={partial} />);
    const trigger = html.match(TRIGGER_TAG)?.[0] ?? "";
    const classes = (trigger.match(CLASS_ATTRIBUTE)?.[1] ?? "").split(" ");
    expect(classes).toContain("aria-expanded:bg-transparent");
    expect(classes).not.toContain("aria-expanded:bg-accent");
  });

  it("when the button wraps, the row gap is larger than its negative margin plus the focus ring", () => {
    const html = renderToStaticMarkup(<QualityBanner quality={partial} />);
    const triggerClasses = classesOf(html.match(TRIGGER_TAG)?.[0] ?? "");
    const rowClasses = classesOf(html.match(ROW_TAG)?.[0] ?? "");
    expect(rowClasses).toContain("flex-wrap");
    const gap = unitsOf(rowClasses, GAP_Y_CLASS);
    const margin = unitsOf(triggerClasses, MARGIN_Y_CLASS);
    const touchMargin = unitsOf(triggerClasses, TOUCH_MARGIN_Y_CLASS);
    expect(margin).toBeGreaterThan(0);
    expect(touchMargin).toBeGreaterThan(0);
    expect(gap * 4).toBeGreaterThan(margin * 4 + FOCUS_RING_PX);
    expect(gap * 4).toBeGreaterThan(touchMargin * 4 + FOCUS_RING_PX);
  });

  it("complete data stay a quiet line with no button", () => {
    const html = renderToStaticMarkup(
      <QualityBanner quality={{ ...partial, level: "complete", missing: [] }} />
    );
    expect(html).toContain("Dados completos para este período");
    expect(html).not.toContain("Ver o que falta");
  });
});
