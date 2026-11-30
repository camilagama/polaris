// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { paymentLines, planHeadline } from "./subscription-model";
import { PlanCard } from "./subscription-parts";

const PLAN: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: 1,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
  method: "card",
  nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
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
  state: "active",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 26 },
};

const NOW = new Date("2026-11-20T15:00:00.000Z");

afterEach(cleanup);

describe("os valores em reais do Pro ativo", () => {
  it("a próxima cobrança escreve o valor pelo componente de dinheiro, em mono, e as palavras ficam fora dele", () => {
    expect(paymentLines(PLAN)).not.toBeNull();
    render(<PlanCard headline={planHeadline(PLAN, NOW)} plan={PLAN} />);
    const label = screen.getByText("Próxima cobrança");
    const value = label.parentElement?.querySelector("dd") as HTMLElement;
    const amount = within(value).getByText("R$ 24,90");
    expect(amount.className).toContain("font-mono");
    expect(value.textContent).toContain("23/11/2026");
    expect(amount.parentElement).toBe(value);
    expect(value.className).not.toContain("font-mono");
  });
});
