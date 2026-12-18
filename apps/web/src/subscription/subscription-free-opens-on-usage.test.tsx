import type { BillingPlanView } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { planHeadline } from "./subscription-model";
import { PlanCard } from "./subscription-parts";

const NOW = new Date("2026-10-23T15:00:00Z");

const FREE: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 50, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [{ amount: "24.90", cycleMonths: 1 }],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: true,
  usage: { goals: 1, images: 12, variants: 38 },
};

function render(plan: BillingPlanView): string {
  return renderToStaticMarkup(
    <PlanCard headline={planHeadline(plan, NOW)} plan={plan} />
  );
}

const PROGRESS_LABELS = /role="progressbar"[^>]*aria-label="([^"]*)"/g;
const YOU_USE = /Você usa/;
const OPENS_ON_USAGE = /^<div class="[^"]*" data-usage-lines/;
const PANEL_START = /data-slot="card-frame-panel"[^>]*>/;

function progressNames(html: string): string[] {
  return [...html.matchAll(PROGRESS_LABELS)].map((found) => found[1] ?? "");
}

function afterPanelOpens(html: string): string {
  const found = PANEL_START.exec(html);
  expect(found).not.toBeNull();
  return html.slice((found?.index ?? 0) + (found?.[0].length ?? 0));
}

describe("the Plano Free card of the Assinatura", () => {
  it("does not say the variants in a sentence: the usage lines already do", () => {
    for (const plan of [
      FREE,
      { ...FREE, limits: { ...FREE.limits, variants: 2000 } },
      { ...FREE, limits: { ...FREE.limits, variants: null } },
    ]) {
      expect(render(plan)).not.toMatch(YOU_USE);
    }
  });

  it("opens on the usage lines, with no gap where the sentence was, and keeps the spoken name of the bars", () => {
    const html = render(FREE);
    expect(afterPanelOpens(html)).toMatch(OPENS_ON_USAGE);
    expect(progressNames(html)).toEqual([
      "Variantes: 38 de 50",
      "Imagens: 12 de 50",
      "Metas em andamento: 1 de 1, no limite",
    ]);
  });

  it("keeps the sentence and the badge of Free over the limit", () => {
    const html = render({ ...FREE, state: "free_over_limit" });
    expect(html).toContain(">acima do limite</span>");
    expect(html).toContain(
      "Sua loja passou de um limite do plano Free. Seus dados estão guardados."
    );
  });
});
