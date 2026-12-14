import type { PaymentProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  createBlankSaleForm,
  evaluateSaleForm,
  formFieldKeys,
  NO_PROFILE_CHOICE,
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
} from "./sale-form-model";

const profileId = "44444444-4444-4444-8444-444444444444";
const READ_FAILED_MESSAGE =
  "Não foi possível ler as formas de receber. Tente novamente ou escolha “Não informar”.";
const STALE_MESSAGE =
  "A forma de receber escolhida não está na lista de formas de receber ativas. Escolha novamente.";

const profile: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  id: profileId,
  name: "Maquininha Aurora",
  organizationId: "org_1",
  rules: [],
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 3,
};

function formWithProfileChosen(): SaleFormState {
  let form = createBlankSaleForm(() => "line-1");
  form = selectItemProduct(
    form,
    "line-1",
    "11111111-1111-4111-8111-111111111111"
  );
  form = selectItemVariant(
    form,
    "line-1",
    "22222222-2222-4222-8222-222222222222",
    "Camiseta Azul"
  );
  form = updateItem(form, "line-1", {
    chargedUnitPrice: "49,90",
    listedUnitPrice: "49,90",
    quantity: "2",
  });
  form = selectPaymentMethod(form, "pix");
  return selectProfileChoice(form, profileId, [profile]);
}

function splitFormWithSecondProfileChosen(): SaleFormState {
  let form = startSplit(formWithProfileChosen());
  form = setFirstPartAmount(form, "50,00", "99.80");
  form = setSecondPartAmount(form, "49,80", "99.80");
  form = selectSecondPaymentMethod(form, "cash");
  return selectSecondProfileChoice(form, profileId, [profile]);
}

function evaluate(
  form: SaleFormState,
  profiles: readonly PaymentProfileReadModel[],
  profilesReady: boolean,
  { profilesFailed = false, showRequired = true } = {}
) {
  return evaluateSaleForm(
    form,
    { profiles, profilesFailed, profilesReady, stock: {} },
    { showRequired }
  );
}

describe("a profile chosen before the profile list is read", () => {
  it("is not called inactive while the list loads, and the sale stays blocked", () => {
    const evaluation = evaluate(formWithProfileChosen(), [], false);
    expect(evaluation.errors[formFieldKeys.profile]).toBeUndefined();
    expect(evaluation.body).toBeNull();
  });

  it("is called inactive once the list is read without it", () => {
    const evaluation = evaluate(formWithProfileChosen(), [], true);
    expect(evaluation.errors[formFieldKeys.profile]).toBe(STALE_MESSAGE);
    expect(evaluation.body).toBeNull();
  });

  it("is accepted once the list is read with it", () => {
    const evaluation = evaluate(formWithProfileChosen(), [profile], true);
    expect(evaluation.errors[formFieldKeys.profile]).toBeUndefined();
  });

  it("holds for the second part of a split too", () => {
    const loading = evaluate(splitFormWithSecondProfileChosen(), [], false);
    expect(loading.errors[formFieldKeys.secondProfile]).toBeUndefined();
    expect(loading.body).toBeNull();
    const read = evaluate(splitFormWithSecondProfileChosen(), [], true);
    expect(read.errors[formFieldKeys.secondProfile]).toBe(
      "A forma de receber da parte 2 não está na lista de formas de receber ativas. Escolha novamente."
    );
  });
});

describe("a profile chosen while reading the profile list failed", () => {
  const failed = { profilesFailed: true };

  it("says the read failed, and only once the person tries to confirm", () => {
    const touched = evaluate(formWithProfileChosen(), [], false, failed);
    expect(touched.errors[formFieldKeys.profile]).toBe(READ_FAILED_MESSAGE);
    expect(touched.firstIssueKey).toBe(formFieldKeys.profile);
    expect(touched.body).toBeNull();
    const untouched = evaluate(formWithProfileChosen(), [], false, {
      profilesFailed: true,
      showRequired: false,
    });
    expect(untouched.errors[formFieldKeys.profile]).toBeUndefined();
    expect(untouched.body).toBeNull();
  });

  it("says it for the second part of a split too", () => {
    const touched = evaluate(
      splitFormWithSecondProfileChosen(),
      [],
      false,
      failed
    );
    expect(touched.errors[formFieldKeys.secondProfile]).toBe(
      READ_FAILED_MESSAGE
    );
    const untouched = evaluate(splitFormWithSecondProfileChosen(), [], false, {
      profilesFailed: true,
      showRequired: false,
    });
    expect(untouched.errors[formFieldKeys.secondProfile]).toBeUndefined();
  });

  it('leaves "Não informar" free to go on', () => {
    const form = selectProfileChoice(
      formWithProfileChosen(),
      NO_PROFILE_CHOICE,
      []
    );
    const evaluation = evaluate(form, [], false, failed);
    expect(evaluation.errors[formFieldKeys.profile]).toBeUndefined();
    expect(evaluation.body).not.toBeNull();
  });

  it("does not speak while the list is only loading", () => {
    const loading = evaluate(formWithProfileChosen(), [], false);
    expect(loading.errors[formFieldKeys.profile]).toBeUndefined();
  });
});
