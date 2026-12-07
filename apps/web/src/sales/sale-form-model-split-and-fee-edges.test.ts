import type { PaymentProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  createBlankSaleForm,
  type EvaluationContext,
  evaluateSaleForm,
  prepareConfirmation,
  type SaleFormState,
  selectItemProduct,
  selectItemVariant,
  selectPaymentMethod,
  selectProfileChoice,
  selectSecondPaymentMethod,
  selectSecondProfileChoice,
  setFirstPartAmount,
  setSecondPartAmount,
  startSplit,
  updateItem,
  updateSecondPayment,
} from "./sale-form-model";

const productId = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";
const profileId = "44444444-4444-4444-8444-444444444444";
const pixRuleId = "66666666-6666-4666-8666-666666666666";
const cashRuleId = "77777777-7777-4777-8777-777777777777";
const noFee = { fixedAmount: null, mode: "none", percentage: null } as const;

function profileWith(
  processingFee: PaymentProfileReadModel["rules"][number]["processingFee"]
): PaymentProfileReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    id: profileId,
    name: "Maquininha Aurora",
    organizationId: "org_1",
    rules: [
      {
        anticipationFee: noFee,
        expectedSettlementDays: 1,
        id: pixRuleId,
        installmentPlan: null,
        installments: null,
        method: "pix",
        processingFee,
      },
      {
        anticipationFee: noFee,
        expectedSettlementDays: 0,
        id: cashRuleId,
        installmentPlan: null,
        installments: null,
        method: "cash",
        processingFee: noFee,
      },
    ],
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 3,
  };
}

const context = (profile = profileWith(noFee)): EvaluationContext => ({
  profiles: [profile],
  stock: {},
});

const now = new Date("2026-10-14T12:00:00.000Z");

const evaluate = (form: SaleFormState, ctx = context()) =>
  evaluateSaleForm(form, ctx, { now, showRequired: false });

/** A complete sale of 99,80 (2 × 49,90) in one payment: Pix, no profile yet. */
function oneGo(): SaleFormState {
  let form = createBlankSaleForm(() => "line-1");
  form = selectItemProduct(form, "line-1", productId);
  form = selectItemVariant(form, "line-1", variantId, "Camiseta Azul");
  form = updateItem(form, "line-1", {
    chargedUnitPrice: "49,90",
    listedUnitPrice: "49,90",
    quantity: "2",
  });
  return selectPaymentMethod(form, "pix");
}

/** The same sale in two parts, the first in Pix and the second in cash, both with the profile. */
function inTwoParts(first: string, second: string | null): SaleFormState {
  const profile = profileWith(noFee);
  let form = startSplit(selectProfileChoice(oneGo(), profileId, [profile]));
  form = setFirstPartAmount(form, first, "99.80");
  if (second !== null) {
    form = setSecondPartAmount(form, second, "99.80");
  }
  form = selectSecondPaymentMethod(form, "cash");
  return selectSecondProfileChoice(form, profileId, [profile]);
}

describe("a sale paid in two parts whose first amount cannot be read", () => {
  it("is not weighed against the total, and no balance is reported", () => {
    const evaluation = evaluate(inTwoParts("abc", "10,00"));

    expect(evaluation.split?.balance).toBeNull();
    expect(evaluation.split?.mismatchKey).toBeNull();
  });
});

describe("the fee preview of each part of a sale paid in two parts", () => {
  it("has none for a part whose profile is not chosen, and one for the part that is complete", () => {
    const profile = profileWith(noFee);
    let form = startSplit(selectProfileChoice(oneGo(), profileId, [profile]));
    form = setFirstPartAmount(form, "50,00", "99.80");
    form = selectSecondPaymentMethod(form, "cash");

    const previews = evaluate(form).split?.partPreviews;

    expect(previews?.[0]).toMatchObject({ feeCents: 0n });
    expect(previews?.[1]).toBeNull();
  });

  it("has none for a second part left with nothing when the first takes the whole total", () => {
    const previews = evaluate(inTwoParts("99,80", null)).split?.partPreviews;

    expect(previews?.[0]).toMatchObject({ feeCents: 0n });
    expect(previews?.[1]).toBeNull();
  });

  it("adds the fees of both parts and calls the sum zero when no part charges", () => {
    const total = evaluate(inTwoParts("50,00", null)).split?.feesTotal;

    expect(total).toEqual({ text: "R$ 0,00", tone: "zero" });
  });
});

describe("what the summary says of a part paid with a card and no installments typed", () => {
  it("names the method alone and asks for the installments and who splits them, when the field has only spaces", () => {
    const form = updateSecondPayment(
      selectSecondPaymentMethod(inTwoParts("50,00", null), "credit_card"),
      { installments: "  " }
    );

    expect(evaluate(form).split?.parts[1]).toMatchObject({
      support: "falta escolher as parcelas e quem parcela",
      title: "Crédito",
    });
  });
});

describe("the fee of one payment taken from the profile", () => {
  it("counts a fixed processing fee, with no anticipation fee to add", () => {
    const fixed = {
      fixedAmount: "0.50",
      mode: "fixed",
      percentage: null,
    } as const;
    const form = selectProfileChoice(oneGo(), profileId, [profileWith(fixed)]);

    expect(
      evaluate(form, context(profileWith(fixed))).feePreview?.feeCents
    ).toBe(50n);
  });
});

describe("whether the method and the profile are chosen", () => {
  it("is false while only one of the two parts has them chosen", () => {
    const form = startSplit(
      selectProfileChoice(oneGo(), profileId, [profileWith(noFee)])
    );
    const evaluation = evaluate(form);

    expect(evaluation.methodChosen).toBe(false);
    expect(evaluation.profileChosen).toBe(false);
  });
});

describe("confirming a sale", () => {
  const { body } = evaluate(inTwoParts("50,00", "49,80"));

  it("takes the body of a sale in two parts as it is when the unanswered attempt kept no profiles", () => {
    if (body === null) {
      throw new Error("the form is complete");
    }

    const prepared = prepareConfirmation({
      attemptUnsettled: true,
      body,
      createId: () => "33333333-3333-4333-8333-333333333333",
      now,
      organizationId: "org_1",
      previousAttempt: {
        commandId: "33333333-3333-4333-8333-333333333333",
        occurredAt: now.toISOString(),
        recordedAt: now.toISOString(),
        signature: "other",
      },
    });

    if (!prepared.ok) {
      throw new Error(prepared.message);
    }
    const { payments } = prepared.request;
    expect(payments).toEqual(body.payments);
  });

  it("accepts a sale date one minute ahead of the device clock, inside the tolerance", () => {
    if (body === null) {
      throw new Error("the form is complete");
    }

    const prepared = prepareConfirmation({
      body,
      createId: () => "33333333-3333-4333-8333-333333333333",
      now,
      occurredAtOverride: new Date(now.getTime() + 60_000).toISOString(),
      organizationId: "org_1",
      previousAttempt: null,
    });

    expect(prepared.ok).toBe(true);
  });

  it("refuses a body that does not pass the final validation, without an attempt", () => {
    if (body === null) {
      throw new Error("the form is complete");
    }

    const prepared = prepareConfirmation({
      body: { ...body, items: [] },
      createId: () => "33333333-3333-4333-8333-333333333333",
      now,
      organizationId: "org_1",
      previousAttempt: null,
    });

    expect(prepared).toEqual({
      message:
        "Os dados da venda não passaram na validação final. Revise itens, ajustes e pagamento.",
      ok: false,
    });
  });
});
