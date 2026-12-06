import type { BillingPlanView } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  checkoutRefusal,
  offerCycles,
  paymentLines,
  planHeadline,
  readRefusal,
  resubscribeLine,
  waitsForProvider,
} from "./subscription-model";

/**
 * Edges of the Assinatura text that follow the plan read to the letter: which paid store is told "Renovação
 * cancelada" (both the cancelled flag and the end of access, never one alone), what the "Cobrança" line says when the
 * next charge is missing or has no amount yet, the day a store may subscribe again, the bonus of a longer cycle against a
 * monthly price of zero or of exactly one month saved, what the screen waits for after the card's page said no, and the
 * refusals that never offer a retry. The reads are written by hand; nothing here depends on the clock.
 */
const NOW = new Date("2026-11-10T15:00:00.000Z");

function rpcError(code: string, reason: string) {
  return { code, data: { reason }, message: "" };
}

function plan(overrides: Partial<BillingPlanView> = {}): BillingPlanView {
  return {
    accessEndsAt: null,
    cycleMonths: null,
    kept: { historyMonths: 3, products: 18, sales: 47 },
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
  };
}

describe("who is told the renewal was cancelled", () => {
  it("a paid store with a known end of access and the renewal kept is still the Plano Pro", () => {
    const headline = planHeadline(
      plan({
        accessEndsAt: "2026-11-24T03:00:00.000Z",
        cycleMonths: 1,
        method: "card",
        state: "active",
      }),
      NOW
    );

    expect(headline.title).toBe("Plano Pro");
    expect(headline.badge?.text).toBe("Ativo");
  });

  it("a cancelled renewal with no end of access does not invent a day", () => {
    const headline = planHeadline(
      plan({ accessEndsAt: null, renewalCancelled: true, state: "active" }),
      NOW
    );

    expect(headline.title).toBe("Plano Pro");
    expect(headline.badge?.text).toBe("Ativo");
  });
});

describe("the Cobrança line of the Pagamento block", () => {
  it("names the cycle alone when no charge is coming", () => {
    expect(
      paymentLines(
        plan({
          cycleMonths: 6,
          method: "card",
          nextCharge: null,
          state: "trialing",
        })
      )
    ).toEqual([
      { label: "Como paga", value: "Cartão de crédito" },
      { label: "Cobrança", value: "Semestral" },
    ]);
  });

  it("names the cycle alone in the trial when the first charge has no amount yet", () => {
    expect(
      paymentLines(
        plan({
          cycleMonths: 1,
          method: "pix_automatic",
          nextCharge: { amount: null, cycleMonths: 1, on: "2026-11-17" },
          state: "trialing",
        })
      )
    ).toEqual([
      { label: "Como paga", value: "Pix Automático" },
      { label: "Cobrança", value: "Mensal" },
      { label: "Primeira cobrança", value: "17/11/2026" },
    ]);
  });
});

describe("the day a store whose renewal was cancelled may subscribe again", () => {
  it("is no line without a day", () => {
    expect(resubscribeLine(plan({ resubscribeFrom: null }))).toBeNull();
  });

  it("names the day after the last one already paid for", () => {
    expect(
      resubscribeLine(plan({ resubscribeFrom: "2026-11-24T03:00:00.000Z" }))
    ).toBe(
      "Dá para assinar de novo depois de 23/11/2026, quando este período termina."
    );
  });
});

describe("the bonus of a longer cycle", () => {
  it("is none, and nothing is divided, when the monthly price is zero", () => {
    const cycles = offerCycles(
      plan({
        offer: {
          methods: ["card"],
          prices: [
            { amount: "0.00", cycleMonths: 1 },
            { amount: "249.00", cycleMonths: 12 },
          ],
        },
      })
    );

    expect(cycles.map((cycle) => cycle.bonus)).toEqual([null, null]);
  });
});

describe("the bonus of a cycle that saves exactly one month", () => {
  it("is named in the singular", () => {
    const cycles = offerCycles(
      plan({
        offer: {
          methods: ["card"],
          prices: [
            { amount: "24.90", cycleMonths: 1 },
            { amount: "124.50", cycleMonths: 6 },
          ],
        },
      })
    );

    expect(cycles.map((cycle) => cycle.bonus)).toEqual([null, "1 mês grátis"]);
  });
});

describe("what the screen waits for after the card's page said no payment was made", () => {
  it("does not wait for a plan still without its payment method", () => {
    expect(waitsForProvider(plan({ state: "trial_setup" }), "cancelada")).toBe(
      false
    );
  });

  it("does not wait for a Free store after an expired page", () => {
    expect(waitsForProvider(plan({ state: "free" }), "expirada")).toBe(false);
  });
});

describe("the refusals that never offer another try", () => {
  it("a payer the provider did not accept is neither re-read nor retried", () => {
    expect(
      checkoutRefusal(rpcError("BAD_REQUEST", "payer_not_accepted"))
    ).toMatchObject({ reread: false, retry: false });
  });

  it("a plan that cannot be read because billing is not configured is not retried, whatever the code", () => {
    expect(
      readRefusal(rpcError("SERVICE_UNAVAILABLE", "billing_not_configured"))
    ).toMatchObject({ retry: false });
  });
});
