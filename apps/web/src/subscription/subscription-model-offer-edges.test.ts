import type { BillingPlanView } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  offerCycles,
  paymentLines,
  waitsForProvider,
} from "./subscription-model";

function plan(overrides: Partial<BillingPlanView> = {}): BillingPlanView {
  return {
    accessEndsAt: null,
    cycleMonths: null,
    kept: { historyMonths: 0, products: 0, sales: 0 },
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
    usage: { goals: 0, images: 0, variants: 0 },
    ...overrides,
  };
}

const SIX_MONTHS_UNIT = /^por semestre · R\$\s16,68 por mês$/;

describe("offerCycles: o preço por mês de um ciclo longo", () => {
  it("arredonda meio para cima ao centavo: 100,05 em 6 meses (1667,5 centavos) são 16,68, e não 16,67", () => {
    const cycles = offerCycles(
      plan({
        offer: {
          methods: ["card"],
          prices: [
            { amount: "24.90", cycleMonths: 1 },
            { amount: "100.05", cycleMonths: 6 },
          ],
        },
      })
    );
    expect(cycles[1]?.unit).toMatch(SIX_MONTHS_UNIT);
  });
});

describe("paymentLines: a cobrança de outro ciclo não leva o valor ao lado do ciclo atual", () => {
  it("com a renovação cancelada, a linha Cobrança diz só o ciclo, mesmo com o valor do outro ciclo na leitura", () => {
    const lines = paymentLines(
      plan({
        cycleMonths: 1,
        method: "card",
        nextCharge: { amount: "249.00", cycleMonths: 12, on: "2026-12-12" },
        renewalCancelled: true,
        state: "active",
      })
    );
    expect(lines?.find((line) => line.label === "Cobrança")?.value).toBe(
      "Mensal"
    );
  });
});

describe("waitsForProvider: Free acima do limite que volta do pagamento concluído", () => {
  it("espera o fato do provedor, como o Free", () => {
    expect(
      waitsForProvider(plan({ state: "free_over_limit" }), "concluida")
    ).toBe(true);
  });
});
