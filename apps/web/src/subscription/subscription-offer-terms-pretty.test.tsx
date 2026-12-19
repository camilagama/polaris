// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OfferCard } from "./subscription-offer";

const noop = () => undefined;

const plan: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card"],
    prices: [{ amount: "24.90", cycleMonths: 1 }],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 26 },
};

function renderOffer() {
  return render(
    <OfferCard
      now={new Date("2026-11-20T15:00:00.000Z")}
      onEdit={noop}
      online
      onReread={noop}
      onStart={noop}
      organizationId="org_1"
      payerDefaults={{ email: "dono@loja.test", name: "Dono" }}
      pending={false}
      plan={plan}
      refusal={null}
    />
  );
}

afterEach(cleanup);

describe("os termos da oferta com o teste grátis já usado", () => {
  it("mantêm text-pretty no parágrafo, para 'hoje.' não ficar sozinho na última linha", () => {
    renderOffer();
    const paragraph = screen
      .getByTestId("subscription-terms")
      .querySelector("p");
    expect(paragraph?.textContent.replace(/\s+/g, " ")).toContain(
      "Seu teste grátis já foi usado. A primeira cobrança, de R$ 24,90, é hoje."
    );
    expect(paragraph?.classList.contains("text-pretty")).toBe(true);
  });
});
