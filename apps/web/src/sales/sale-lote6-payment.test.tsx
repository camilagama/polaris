import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  createBlankSaleForm,
  selectPaymentMethod,
  type SaleFormState,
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

function render(form: SaleFormState): string {
  return renderToStaticMarkup(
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
      split={NO_SPLIT}
      timezone="America/Sao_Paulo"
    />
  );
}

describe("a caixa de antecipar o recebimento", () => {
  const blank = createBlankSaleForm(() => "d1");

  it("não aparece com Pix marcado nem sem método", () => {
    for (const form of [blank, selectPaymentMethod(blank, "pix")]) {
      const html = render(form);
      expect(html).not.toContain("Pretendo antecipar este recebimento");
      expect(html).not.toContain("Só para cartão de crédito.");
    }
  });

  it("aparece, com o aviso de que só registra a intenção, quando a forma é Crédito", () => {
    const html = render(selectPaymentMethod(blank, "credit_card"));
    expect(html).toContain("Pretendo antecipar este recebimento");
    expect(html).toContain("Só registra a intenção.");
  });
});
