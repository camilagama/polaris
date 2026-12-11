// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProTeaser } from "./subscription-parts";

const SALE_LINE = /No plano mensal, o Pro custa/;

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
      { amount: "249.00", cycleMonths: 12 },
      { amount: "24.90", cycleMonths: 1 },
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
  usage: { goals: 1, images: 12, variants: 26 },
};

afterEach(cleanup);

describe("a frase do Pro no cartão Free", () => {
  it("junta 'R$ 24,90 por mês.' num trecho só e o texto continua o mesmo", () => {
    render(<ProTeaser plan={PLAN} />);
    const line = screen.getByText(SALE_LINE);
    expect(line.textContent).toBe(
      "No plano mensal, o Pro custa R$ 24,90 por mês."
    );
    const held = [...line.querySelectorAll("span.inline-block.max-w-full")];
    expect(held.map((piece) => piece.textContent)).toEqual([
      "R$ 24,90 por mês.",
    ]);
  });
});
