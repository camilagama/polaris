// @vitest-environment happy-dom
import type { ConfirmedSaleReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmedSaleView } from "./sale-form-model";

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { SaleReceipt } = await import("./sale-receipt");
const { ConfirmedSalePanel } = await import("./sale-confirmed-panel");

const CONFIRMED_LABEL = /^Confirmada no Polaris/;
const DAY_AND_TIME = /^01\/05\/2026,\s\d{2}:\d{2}$/;
const ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

const item = {
  chargedUnitPrice: "20.00",
  listedUnitPrice: "20.00",
  position: 0,
  productId: ID,
  productLabel: "Vela",
  quantity: 1,
  unitCost: "7.1500",
  variantId: ID,
};

/** A store names the way it receives as it likes, an amount included. */
const read: ConfirmedSaleReadModel = {
  adjustments: [],
  items: [
    item,
    { ...item, position: 1, productLabel: "Difusor", variantId: OTHER_ID },
  ],
  payment: {
    amount: "40.00",
    anticipationFee: {
      amount: "0.00",
      fixedAmount: null,
      mode: "not_applicable",
      percentage: null,
    },
    anticipationRequested: false,
    expectedSettlementDays: null,
    installmentPlan: null,
    installments: null,
    method: "pix",
    paymentProfileId: ID,
    paymentProfileName: "Taxa fixa R$ 0,99",
    paymentProfileRuleId: null,
    paymentProfileVersion: 1,
    processingFee: {
      amount: null,
      fixedAmount: null,
      mode: "unknown",
      percentage: null,
    },
  },
  replayed: false,
  sale: {
    commandId: ID,
    confirmedAt: "2026-05-01T12:00:01.000Z",
    currency: "BRL",
    id: ID,
    occurredAt: "2026-05-01T12:00:00.000Z",
    occurredOn: "2026-05-01",
    recordedAt: null,
  },
  totals: {
    discountTotal: "0.00",
    freightTotal: "0.00",
    paymentSurchargeTotal: "0.00",
    subtotal: "40.00",
    surchargeTotal: "0.00",
    totalDue: "40.00",
  },
};

const sale = confirmedSaleView(read);
const receipt = () => <SaleReceipt sale={sale} status={<span />} />;
const summary = () => (
  <ConfirmedSalePanel
    firstSale={false}
    organizationId="loja-a"
    panelRef={createRef()}
    sale={sale}
  />
);

/** All the text of the page: an amount that escaped the mask would be in it. */
const shown = () => document.body.textContent ?? "";

beforeEach(() => {
  state.hidden = false;
});
afterEach(cleanup);

describe.each([
  ["the receipt", receipt],
  ["the summary after confirming", summary],
])("%s with the values hidden", (_, screenOf) => {
  it("masks the recorded cost of each item", () => {
    state.hidden = true;
    render(screenOf());

    expect(shown().split("Custo unitário registrado: R$ ••••")).toHaveLength(3);
    expect(shown()).not.toContain("7,15");
  });

  it("masks an amount written in the name of the way of receiving", () => {
    state.hidden = true;
    render(screenOf());

    expect(shown()).toContain("Taxa fixa R$ ••••");
    expect(shown()).not.toContain("0,99");
  });
});

describe("the summary after confirming", () => {
  it("lists every item of the sale", () => {
    render(summary());

    expect(screen.getByText("Vela")).toBeTruthy();
    expect(screen.getByText("Difusor")).toBeTruthy();
  });

  it("says the confirmation once, with its time beside it", () => {
    render(summary());

    const labels = screen.getAllByText(CONFIRMED_LABEL);
    expect(labels).toHaveLength(1);
    expect(labels[0]?.nextElementSibling?.textContent).toMatch(DAY_AND_TIME);
  });

  it.each(["desconhecida, não é zero", "desconhecido, não é zero"])(
    "keeps the mark of an unknown on '%s'",
    (words) => {
      render(summary());

      expect(
        screen.getByText(words).closest('[data-slot="badge"]')
      ).toBeTruthy();
    }
  );
});
