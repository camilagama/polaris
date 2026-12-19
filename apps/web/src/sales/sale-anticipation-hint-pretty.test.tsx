// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createBlankSaleForm,
  type SaleFormState,
  selectPaymentMethod,
  selectSecondPaymentMethod,
  startSplit,
} from "./sale-form-model";
import { PaymentSection } from "./sale-payment-section";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const HINT_TEXT = "Só registra a intenção. Não confirma a antecipação.";

const SPLIT = {
  blocker: null,
  evaluation: null,
  handlers: {
    onAcknowledgeSecondReview: noop,
    onAction: noop,
    onEnd: noop,
    onFirstAmountChange: noop,
    onSecondAmountChange: noop,
    onSecondAnticipationChange: noop,
    onSecondInstallmentPlanChange: noop,
    onSecondInstallmentsChange: noop,
    onSecondMethodChange: noop,
    onSecondProfileChange: noop,
    onStart: noop,
  },
};

function blankForm(): SaleFormState {
  return createBlankSaleForm(() => "d1");
}

function singleCreditForm(): SaleFormState {
  return selectPaymentMethod(blankForm(), "credit_card");
}

function splitCreditForm(): SaleFormState {
  return selectSecondPaymentMethod(
    selectPaymentMethod(startSplit(blankForm()), "credit_card"),
    "credit_card"
  );
}

function renderSection(form: SaleFormState): void {
  render(
    <PaymentSection
      disabled={false}
      errors={{}}
      form={form}
      offline={false}
      onAcknowledgeReview={noop}
      onAddAdjustment={noop}
      onAdjustmentChange={noop}
      onAnticipationChange={noop}
      onDateChange={noop}
      onInstallmentPlanChange={noop}
      onInstallmentsChange={noop}
      onMethodChange={noop}
      onProfileChange={noop}
      onRemoveAdjustment={noop}
      onRetry={noop}
      profileOptions={[]}
      profilesView={{ kind: "empty", message: "Nenhum perfil." }}
      singlePaymentText="Um pagamento só."
      split={SPLIT}
      timezone="America/Sao_Paulo"
    />
  );
}

function hint(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (element === null) {
    throw new Error(`Sem parágrafo ${id}`);
  }
  return element;
}

afterEach(cleanup);

describe("o apoio de antecipar não deixa palavra sozinha na última linha", () => {
  it("pagamento único com crédito: o parágrafo tem text-pretty e o texto segue igual", () => {
    renderSection(singleCreditForm());
    const paragraph = hint("sale-anticipation-hint");
    expect(paragraph.tagName).toBe("P");
    expect(paragraph.classList.contains("text-pretty")).toBe(true);
    expect(paragraph.textContent).toBe(HINT_TEXT);
  });

  it("pagamento dividido com crédito nas duas partes: cada parágrafo tem text-pretty e o texto segue igual", () => {
    renderSection(splitCreditForm());
    for (const id of [
      "sale-part-1-anticipation-hint",
      "sale-part-2-anticipation-hint",
    ]) {
      const paragraph = hint(id);
      expect(paragraph.tagName).toBe("P");
      expect(paragraph.classList.contains("text-pretty")).toBe(true);
      expect(paragraph.textContent).toBe(HINT_TEXT);
    }
  });
});
