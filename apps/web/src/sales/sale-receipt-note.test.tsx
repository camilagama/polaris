// @vitest-environment happy-dom
import type { ConfirmedSaleReadModel } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { confirmedSaleView } from "./sale-form-model";
import { SaleReceipt } from "./sale-receipt";

const ID = "11111111-1111-4111-8111-111111111111";
const NOTE =
  "O método não comprova o recebimento. Taxas e prazo são estimativas.";

const noFee = {
  amount: "0.00",
  fixedAmount: null,
  mode: "not_applicable",
  percentage: null,
} as const;

const part = {
  amount: "40.00",
  anticipationFee: noFee,
  anticipationRequested: false,
  expectedSettlementDays: 0,
  installmentPlan: null,
  installments: null,
  method: "pix",
  paymentProfileId: null,
  paymentProfileName: null,
  paymentProfileRuleId: null,
  paymentProfileVersion: null,
  position: 0,
  processingFee: noFee,
} as const;

const read = (
  payments: ConfirmedSaleReadModel["payments"]
): ConfirmedSaleReadModel => ({
  adjustments: [],
  items: [
    {
      chargedUnitPrice: "40.00",
      listedUnitPrice: "40.00",
      position: 0,
      productId: ID,
      productLabel: "Vela",
      quantity: 1,
      unitCost: null,
      variantId: ID,
    },
  ],
  payment: part,
  payments,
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
});

afterEach(cleanup);

describe("the note about the payment on the receipt", () => {
  it.each([
    ["one part", [part]],
    [
      "two parts",
      [
        { ...part, amount: "15.00" },
        { ...part, amount: "25.00", method: "cash" as const, position: 1 },
      ],
    ],
  ])("is written under Pagamento in a sale paid in %s", (_, payments) => {
    render(
      <SaleReceipt
        sale={confirmedSaleView(read(payments))}
        status={<span>Confirmada</span>}
      />
    );
    const block = screen.getByRole("heading", { name: "Pagamento" })
      .parentElement as HTMLElement;
    expect(within(block).getByText(NOTE)).toBeTruthy();
  });
});
