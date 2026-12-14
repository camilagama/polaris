import type {
  ConfirmedSaleReadModel,
  PaymentProfileReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  addAdjustment,
  confirmedSaleView,
  createBlankSaleForm,
  evaluateSaleForm,
  NO_PROFILE_CHOICE,
  NO_RULE_TEXT,
  profilesView,
  type SaleFormState,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  stockView,
  updateAdjustment,
  updateItem,
} from "./sale-form-model";

const productId = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";
const unknownFee = {
  amount: null,
  fixedAmount: null,
  mode: "unknown",
  percentage: null,
} as const;

type Payment = ConfirmedSaleReadModel["payment"];

const pixPayment: Payment = {
  amount: "88.82",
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
  paymentProfileId: null,
  paymentProfileName: null,
  paymentProfileRuleId: null,
  paymentProfileVersion: null,
  processingFee: unknownFee,
};

function saleWith(
  changes: Partial<ConfirmedSaleReadModel> = {}
): ConfirmedSaleReadModel {
  return {
    adjustments: [],
    items: [
      {
        chargedUnitPrice: "49.90",
        listedUnitPrice: "49.90",
        position: 0,
        productId,
        productLabel: "Camiseta · Azul / M",
        quantity: 2,
        unitCost: null,
        variantId,
      },
    ],
    payment: pixPayment,
    replayed: false,
    sale: {
      commandId: "00000000-0000-4000-8000-000000000001",
      confirmedAt: "2026-05-01T12:00:01.000Z",
      currency: "BRL",
      id: "77777777-7777-4777-8777-777777777777",
      occurredAt: "2026-05-01T12:00:00.000Z",
      occurredOn: "2026-05-01",
      recordedAt: null,
    },
    totals: {
      discountTotal: "0.00",
      freightTotal: "0.00",
      paymentSurchargeTotal: "0.00",
      subtotal: "99.80",
      surchargeTotal: "0.00",
      totalDue: "99.80",
    },
    ...changes,
  };
}

const detailOf = (
  details: readonly { label: string; tone: string; value: string }[],
  label: string
) => details.find((detail) => detail.label === label);

describe("the adjustment rows of a confirmed sale", () => {
  it("names a percentage with its rate and a fixed amount without one, and marks only the discount", () => {
    const { totals } = confirmedSaleView(
      saleWith({
        adjustments: [
          {
            amount: "9.98",
            kind: "discount",
            percentage: "10.000000",
            position: 0,
            valueType: "percentage",
          },
          {
            amount: "5.00",
            kind: "surcharge",
            percentage: null,
            position: 1,
            valueType: "fixed",
          },
        ],
      })
    );

    expect(totals.find((row) => row.key === "adjustment-0")).toMatchObject({
      label: "Desconto (10% do subtotal)",
      tone: "discount",
    });
    expect(totals.find((row) => row.key === "adjustment-1")).toMatchObject({
      label: "Acréscimo",
      tone: "normal",
    });
  });
});

describe("the note of a confirmed sale", () => {
  it("starts with the payment hint sentence that names the field Método", () => {
    expect(confirmedSaleView(saleWith()).note).toBe(
      "O método não comprova o recebimento. Taxas e prazo são estimativas."
    );
  });
});

describe("the payment block of a confirmed sale", () => {
  it("says the profile and the rule are missing, and the term unknown, for a sale with no profile", () => {
    const { paymentDetails } = confirmedSaleView(saleWith());

    expect(detailOf(paymentDetails, "Método")?.value).toBe("Pix");
    expect(detailOf(paymentDetails, "Forma de receber")?.value).toBe(
      "Não informada"
    );
    expect(detailOf(paymentDetails, "Regra")?.value).toBe(NO_RULE_TEXT);
    expect(detailOf(paymentDetails, "Prazo")?.tone).toBe("unknown");
  });

  it("names the profile, the exact rule and the term for a sale with a profile", () => {
    const { paymentDetails } = confirmedSaleView(
      saleWith({
        payment: {
          ...pixPayment,
          expectedSettlementDays: 1,
          paymentProfileId: "44444444-4444-4444-8444-444444444444",
          paymentProfileName: "Maquininha Aurora",
          paymentProfileRuleId: "66666666-6666-4666-8666-666666666666",
          paymentProfileVersion: 3,
        },
      })
    );

    expect(detailOf(paymentDetails, "Forma de receber")?.value).toBe(
      "Maquininha Aurora"
    );
    expect(detailOf(paymentDetails, "Regra")?.value).toBe("Regra exata: Pix");
    expect(detailOf(paymentDetails, "Prazo")?.tone).toBe("plain");
  });

  it("writes the installments and who splits them in the method of a card", () => {
    const { paymentDetails } = confirmedSaleView(
      saleWith({
        payment: {
          ...pixPayment,
          installmentPlan: "merchant",
          installments: 3,
          method: "credit_card",
        },
      })
    );

    expect(detailOf(paymentDetails, "Método")?.value).toBe(
      "Cartão de crédito · 3x · Parcelado pelo lojista"
    );
  });
});

describe("the adjustment rows of the summary before confirming", () => {
  it("marks a discount and leaves a surcharge unmarked", () => {
    let form: SaleFormState = createBlankSaleForm(() => "line-1");
    form = selectItemProduct(form, "line-1", productId);
    form = selectItemVariant(form, "line-1", variantId, "Camiseta Azul");
    form = updateItem(form, "line-1", {
      chargedUnitPrice: "49,90",
      listedUnitPrice: "49,90",
      quantity: "2",
    });
    form = selectProfileChoice(
      selectPaymentMethod(form, "pix"),
      NO_PROFILE_CHOICE,
      []
    );
    form = addAdjustment(addAdjustment(form, "adj-1"), "adj-2");
    form = updateAdjustment(form, "adj-1", {
      kind: "discount",
      value: "5,00",
      valueType: "fixed",
    });
    form = updateAdjustment(form, "adj-2", {
      kind: "surcharge",
      value: "3,00",
      valueType: "fixed",
    });

    const { summary } = evaluateSaleForm(
      form,
      { profiles: [], stock: {} },
      { showRequired: true }
    );

    expect(
      summary?.rows
        .filter((row) => row.key.startsWith("adjustment-"))
        .map((row) => row.tone)
    ).toEqual(["discount", "normal"]);
  });
});

function profileNamed(
  name: string,
  status: PaymentProfileReadModel["status"]
): PaymentProfileReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    id: `profile-${name}`,
    name,
    organizationId: "org_1",
    rules: [],
    status,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

describe("the payment profiles offered on the sale screen", () => {
  it("lists the active ones and leaves out the archived", () => {
    const view = profilesView({
      status: "ready",
      value: [
        profileNamed("Antiga", "archived"),
        profileNamed("Aurora", "active"),
      ],
    });

    expect(view).toEqual({
      kind: "ready",
      options: [{ id: "profile-Aurora", label: "Aurora" }],
    });
  });
});

describe("the stock line of a chosen variant", () => {
  it.each([
    ["while the balance is being read", { status: "loading" } as const],
    [
      "when the balance could not be read",
      {
        message: "Não foi possível consultar o estoque.",
        status: "error",
      } as const,
    ],
  ])("does not ask for a stock entry %s", (_label, load) => {
    expect(stockView(load, true)?.needsEntry).toBe(false);
  });
});
