// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OfferCard } from "../subscription/subscription-offer";
import { METHOD_NAMES } from "../subscription/subscription-model";
import { SubscriptionFooter } from "../subscription/subscription-parts";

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
const GIVE_UP = /desistir/;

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
  const refundLine = () =>
    within(screen.getByTestId("subscription-terms")).queryByText((content) =>
      content.startsWith("Depois da primeira cobrança")
    );

  it("no cartão com teste grátis a regra aparece uma vez na tela, no rodapé, e a caixa fica com a cobrança", () => {
    renderOffer();
    render(<SubscriptionFooter plan={PLAN} />);
    const said = screen.getAllByText(GIVE_UP);
    expect(said.map((element) => element.textContent)).toEqual([
      "Você pode desistir em até 7 dias depois da primeira cobrança e receber o valor de volta.",
    ]);
    expect(said[0]?.closest("footer")).not.toBeNull();
    expect(screen.getByTestId("subscription-terms").textContent).toBe(
      "7 dias grátis. A primeira cobrança, de R$ 24,90, é em 27/11/2026. Cancele antes e nada é cobrado."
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
