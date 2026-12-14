import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  type AdjustmentDraft,
  createBlankSaleForm,
  MAX_SALE_ADJUSTMENTS,
} from "./sale-form-model";
import { PaymentSection } from "./sale-payment-section";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const NO_SPLIT = {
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
const DISABLED_ATTRIBUTE = /<button\b[^>]*\sdisabled=""/;

function adjustments(count: number): AdjustmentDraft[] {
  return Array.from({ length: count }, (_, index) => ({
    draftId: `a${index}`,
    kind: "discount" as const,
    value: "5",
    valueType: "fixed" as const,
  }));
}

function addButton(count: number): string {
  const html = renderToStaticMarkup(
    <PaymentSection
      disabled={false}
      errors={{}}
      form={{
        ...createBlankSaleForm(() => "d1"),
        adjustments: adjustments(count),
      }}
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
      profilesView={{
        kind: "empty",
        message: "Nenhuma forma de receber ativa.",
      }}
      singlePaymentText="Um pagamento só."
      split={NO_SPLIT}
      timezone="America/Sao_Paulo"
    />
  );
  const button = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)]
    .map((match) => match[0])
    .find((markup) => markup.includes("Adicionar ajuste"));
  if (!button) {
    throw new Error("Adicionar ajuste is not drawn");
  }
  return button;
}

describe("Adicionar ajuste na Nova venda", () => {
  it("fica ligado até o penúltimo ajuste e desligado quando a venda chega ao máximo", () => {
    expect(addButton(MAX_SALE_ADJUSTMENTS - 1)).not.toMatch(DISABLED_ATTRIBUTE);
    expect(addButton(MAX_SALE_ADJUSTMENTS)).toMatch(DISABLED_ATTRIBUTE);
  });
});
