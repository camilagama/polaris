import type { BillingPlanView } from "@polaris/contracts";
import { REFUND_WINDOW_DAYS } from "@polaris/domain/billing/plan-view";
import { TRIAL_DAYS } from "@polaris/domain/billing/subscription-state";
import { describe, expect, it } from "vitest";
import { commandRefusal } from "../subscription/subscription-commands-model";
import {
  offerTerms,
  planHeadline,
  REFUND_RULE,
  refundRuleLine,
} from "../subscription/subscription-model";

const NOW = new Date("2026-10-23T15:00:00Z");

function plan(overrides: Partial<BillingPlanView> = {}): BillingPlanView {
  return {
    accessEndsAt: null,
    cycleMonths: null,
    kept: { historyMonths: 3, products: 18, sales: 48 },
    limits: { goals: 1, images: 30, variants: 50 },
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
    usage: { goals: 1, images: 12, variants: 38 },
    ...overrides,
  } as BillingPlanView;
}

describe("textos da Assinatura presos aos prazos em dias do domínio", () => {
  it("a oferta do teste no cartão diz quantos dias grátis o domínio dá", () => {
    const terms = offerTerms({
      amount: "24.90",
      method: "card",
      now: NOW,
      trialAvailable: true,
    });
    expect(terms.action).toContain(`${TRIAL_DAYS} dias grátis`);
    expect(terms.lead).toContain(`${TRIAL_DAYS} dias grátis`);
  });

  it("o selo do teste com cartão diz quantos dias grátis o domínio dá", () => {
    const headline = planHeadline(
      plan({ method: "card", state: "trialing" }),
      NOW
    );
    expect(headline.badge?.text).toContain(`${TRIAL_DAYS} dias grátis`);
  });

  it("a regra de desistência diz o prazo do reembolso do domínio", () => {
    expect(REFUND_RULE).toContain(`${REFUND_WINDOW_DAYS} dias`);
  });

  it("a linha da janela encerrada diz os primeiros dias do reembolso do domínio", () => {
    const line = refundRuleLine(
      plan({
        accessEndsAt: "2026-11-11T03:00:00.000Z",
        method: "card",
        refundWindowEndedOn: "2026-10-18",
        state: "active",
      })
    );
    expect(line).toContain(`primeiros ${REFUND_WINDOW_DAYS} dias`);
  });

  it("a recusa de reembolso sem valor diz o prazo em dias do domínio", () => {
    const refusal = commandRefusal("refund", {
      code: "CONFLICT",
      data: { reason: "nothing_to_refund" },
      status: 409,
    });
    expect(refusal.text).toContain(`prazo de ${REFUND_WINDOW_DAYS} dias`);
  });
});
