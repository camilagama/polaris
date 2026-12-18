// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SUPPLIER_LINE } from "./subscription-model";
import { SubscriptionFooter } from "./subscription-parts";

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

describe("o rodapé da Assinatura: CNPJ e número", () => {
  it("prende 'CNPJ 35.584.467/0001-00.' num trecho que não quebra e o texto continua o mesmo", () => {
    const { container } = render(<SubscriptionFooter plan={PLAN} />);
    const line = [...container.querySelectorAll("footer p")].find((p) =>
      p.textContent?.includes("CNPJ")
    );
    expect(line?.textContent).toBe(
      "Polaris, um produto de Agência Summit, CNPJ 35.584.467/0001-00."
    );
    expect(line?.textContent).toBe(SUPPLIER_LINE);
    const held = [...(line?.querySelectorAll("span.whitespace-nowrap") ?? [])];
    expect(held.map((piece) => piece.textContent)).toEqual([
      "CNPJ 35.584.467/0001-00.",
    ]);
  });
});
