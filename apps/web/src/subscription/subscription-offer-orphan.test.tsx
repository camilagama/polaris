// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OfferCard } from "./subscription-offer";

const ANNUAL = /Anual/;
const SEMIANNUAL = /Semestral/;
const MONTHLY = /Mensal/;
const noop = () => undefined;

function planWith(prices: BillingPlanView["offer"]["prices"]): BillingPlanView {
  return {
    accessEndsAt: null,
    cycleMonths: null,
    kept: { historyMonths: 3, products: 18, sales: 47 },
    limits: { goals: 3, images: 50, variants: 50 },
    method: null,
    nextCharge: null,
    offer: { methods: ["card"], prices },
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
}

function renderOffer(prices: BillingPlanView["offer"]["prices"]) {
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
      plan={planWith(prices)}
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

const heldWithWords = (detail: Element) =>
  [...detail.querySelectorAll("span.inline-block")]
    .map((piece) => piece.textContent)
    .filter((text) => text?.includes("por mês"));

afterEach(cleanup);

describe("a unidade do ciclo longo na oferta", () => {
  it("junta 'R$ 20,75 por mês' num trecho só e o texto continua o mesmo", () => {
    renderOffer([
      { amount: "24.90", cycleMonths: 1 },
      { amount: "249.00", cycleMonths: 12 },
    ]);
    const detail = detailOf(ANNUAL);
    expect(detail.textContent).toBe("R$ 249,00 por ano · R$ 20,75 por mês");
    expect(heldWithWords(detail)).toEqual(["R$ 20,75 por mês"]);
  });

  it("vale também para o semestre", () => {
    renderOffer([
      { amount: "24.90", cycleMonths: 1 },
      { amount: "129.00", cycleMonths: 6 },
    ]);
    const detail = detailOf(SEMIANNUAL);
    expect(detail.textContent).toBe(
      "R$ 129,00 por semestre · R$ 21,50 por mês"
    );
    expect(heldWithWords(detail)).toEqual(["R$ 21,50 por mês"]);
  });

  it("o ciclo mensal, que não tem o trecho, fica como era", () => {
    renderOffer([
      { amount: "24.90", cycleMonths: 1 },
      { amount: "249.00", cycleMonths: 12 },
    ]);
    const detail = detailOf(MONTHLY);
    expect(detail.textContent).toBe("R$ 24,90 por mês");
    expect(heldWithWords(detail)).toEqual([]);
  });
});
