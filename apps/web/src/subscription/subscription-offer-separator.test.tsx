// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OfferCard } from "./subscription-offer";

const ANNUAL = /Anual/;
const MONTHLY = /Mensal/;
const noop = () => undefined;

const PRICES: BillingPlanView["offer"]["prices"] = [
  { amount: "24.90", cycleMonths: 1 },
  { amount: "249.00", cycleMonths: 12 },
];

function renderOffer() {
  const plan: BillingPlanView = {
    accessEndsAt: null,
    cycleMonths: null,
    kept: { historyMonths: 3, products: 18, sales: 47 },
    limits: { goals: 3, images: 50, variants: 50 },
    method: null,
    nextCharge: null,
    offer: { methods: ["card"], prices: PRICES },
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

const detailOf = (name: RegExp) => {
  const detail = screen
    .getByRole("radio", { name })
    .closest('[data-slot="field-label"]')
    ?.querySelector('[data-slot="field-description"]');
  if (!detail) {
    throw new Error("the option has no detail");
  }
  return detail;
};

afterEach(cleanup);

describe("o '·' entre os preços do ciclo longo", () => {
  it("fica fora do fluxo, colado ao trecho que o segue, e o texto continua o mesmo", () => {
    renderOffer();
    const detail = detailOf(ANNUAL);
    expect(detail.textContent).toBe("R$ 249,00 por ano · R$ 20,75 por mês");
    const dot = [...detail.querySelectorAll("span")].find(
      (span) => span.textContent?.trim() === "·"
    );
    expect(dot?.className).toContain("absolute");
    expect(dot?.className).toContain("right-full");
    const piece = dot?.nextElementSibling;
    expect(piece?.textContent).toBe("R$ 20,75 por mês");
    expect(piece?.className).toContain("inline-block");
  });

  it("o recorte horizontal que esconde o ponto quando o trecho abre a linha está no detalhe", () => {
    renderOffer();
    expect(detailOf(ANNUAL).firstElementChild?.className).toContain(
      "overflow-x-clip"
    );
  });

  it("o ciclo mensal não tem ponto", () => {
    renderOffer();
    expect(detailOf(MONTHLY).textContent).not.toContain("·");
  });
});
