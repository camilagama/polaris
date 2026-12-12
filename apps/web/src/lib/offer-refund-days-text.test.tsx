// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { REFUND_WINDOW_DAYS } from "@polaris/domain/billing/plan-view";
import { OfferCard } from "../subscription/subscription-offer";
import { METHOD_NAMES } from "../subscription/subscription-model";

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

const noop = () => undefined;

function renderOffer(plan: BillingPlanView = PLAN) {
  return render(
    <OfferCard
      now={new Date("2026-11-20T15:00:00.000Z")}
      onEdit={noop}
      onReread={noop}
      onStart={noop}
      online
      organizationId="org_1"
      payerDefaults={{ email: "dono@loja.test", name: "Dono" }}
      pending={false}
      plan={plan}
      refusal={null}
    />
  );
}

afterEach(cleanup);

describe("a frase do prazo de desistência na oferta do Pro", () => {
  const REFUND_SENTENCE =
    "Depois da primeira cobrança você ainda pode desistir em até 7 dias e receber o valor de volta.";
  const refundLine = () =>
    within(screen.getByTestId("subscription-terms")).queryByText((content) =>
      content.startsWith("Depois da primeira cobrança")
    );

  it("no cartão com teste grátis a frase sai inteira, com o prazo da regra de negócio e um espaço só", () => {
    renderOffer();
    expect(refundLine()?.textContent).toBe(REFUND_SENTENCE);
    expect(refundLine()?.textContent).toContain(
      `até ${REFUND_WINDOW_DAYS} dias`
    );
  });

  it("no Pix a frase não aparece", () => {
    renderOffer({
      ...PLAN,
      offer: { ...PLAN.offer, methods: ["pix_automatic"] },
    });
    const chosen = within(
      screen.getByRole("radiogroup", { name: "Como pagar" })
    ).getByRole("radio", { checked: true });
    expect(chosen.closest("label")?.textContent).toContain(
      METHOD_NAMES.pix_automatic
    );
    expect(refundLine()).toBeNull();
  });

  it("sem teste grátis a frase não aparece", () => {
    renderOffer({ ...PLAN, trialAvailable: false });
    expect(refundLine()).toBeNull();
  });
});
