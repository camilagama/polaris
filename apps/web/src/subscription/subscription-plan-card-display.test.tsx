// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

const { planHeadline, refundRuleLine } = await import("./subscription-model");
const { PlanCard, ProTeaser, SubscriptionFooter } = await import(
  "./subscription-parts"
);

const PLAN: BillingPlanView = {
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
  usage: { goals: 1, images: 12, variants: 10 },
};
const NOW = new Date("2026-12-15T15:00:00.000Z");

const show = (plan: BillingPlanView) =>
  render(<PlanCard headline={planHeadline(plan, NOW)} plan={plan} />);

beforeEach(() => {
  state.hidden = false;
});
afterEach(cleanup);

describe("o cartão do plano da Assinatura", () => {
  it("à espera do método de pagamento, não mostra o uso dos limites", () => {
    show({ ...PLAN, state: "trial_setup" });

    expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
    expect(screen.queryByText("Variantes")).toBeNull();
  });

  it("mostra a linha de apoio quando o estado não tem selo", () => {
    show({ ...PLAN, state: "trial_setup" });

    expect(
      screen.getByText("O teste começa quando o pagamento ficar pronto.")
    ).toBeTruthy();
  });

  it("mostra o selo quando o estado não tem linha de apoio", () => {
    show({ ...PLAN, method: "pix_automatic", state: "trialing" });

    expect(screen.getByText("teste grátis")).toBeTruthy();
  });

  it("com os valores escondidos, a linha de apoio não mostra o valor da cobrança", () => {
    const plan: BillingPlanView = {
      ...PLAN,
      cycleMonths: 1,
      nextCharge: { amount: "24.90", cycleMonths: 1, on: "2027-01-14" },
      state: "active",
    };
    expect(planHeadline(plan, NOW).support).toContain("24,90");
    state.hidden = true;

    const { container } = show(plan);

    expect(container.textContent).toContain("14/01/2027");
    expect(container.textContent).not.toContain("24,90");
  });

  it("com os valores escondidos, a frase de venda não mostra o preço", () => {
    state.hidden = true;

    const { container } = render(<ProTeaser plan={PLAN} />);

    expect(container.textContent).toContain("No plano mensal, o Pro custa");
    expect(container.textContent).not.toContain("24,90");
  });

  it("o rodapé diz a regra do reembolso quando ela vale", () => {
    const rule = refundRuleLine(PLAN);
    expect(rule).toBeTruthy();

    render(<SubscriptionFooter plan={PLAN} />);

    expect(screen.getByText(rule as string)).toBeTruthy();
  });
});
