// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AdjustmentDraft,
  adjustmentFieldKey,
  createBlankSaleForm,
  formFieldKeys,
  joinSaleDate,
  type SaleFormState,
  selectPaymentMethod,
} from "./sale-form-model";
import { PaymentSection } from "./sale-payment-section";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const NO_ERRORS: Record<string, string> = {};
const SPLIT_BUTTON = { name: "Dividir pagamento" };
const NOVEMBER_FIRST = /domingo, 1 de novembro de 2026/;
const CLOSE_EXTRAS = { name: "Fechar data e ajustes" };
const OPEN_EXTRAS = { name: "Alterar data e ajustes" };

function baseForm(extra: Partial<SaleFormState> = {}): SaleFormState {
  return {
    ...selectPaymentMethod(
      createBlankSaleForm(() => "d1"),
      "pix"
    ),
    ...extra,
  };
}

function adjustment(kind: AdjustmentDraft["kind"]): AdjustmentDraft {
  return { draftId: "a1", kind, value: "999", valueType: "fixed" };
}

interface SectionProps {
  blocker?: string | null;
  errors?: Record<string, string>;
  initial: SaleFormState;
  onStart?: () => void;
}

/** The page's part that matters here: it keeps the typed date. */
function Section({
  blocker = null,
  errors = NO_ERRORS,
  initial,
  onStart = noop,
}: SectionProps) {
  const [form, setForm] = useState(initial);
  const handleDate = useCallback(
    (value: string) =>
      setForm((current) => ({ ...current, occurredAtLocal: value })),
    []
  );
  return (
    <PaymentSection
      disabled={false}
      errors={errors}
      form={form}
      offline={false}
      onAcknowledgeReview={noop}
      onAddAdjustment={noop}
      onAdjustmentChange={noop}
      onAnticipationChange={noop}
      onDateChange={handleDate}
      onInstallmentPlanChange={noop}
      onInstallmentsChange={noop}
      onMethodChange={noop}
      onProfileChange={noop}
      onRemoveAdjustment={noop}
      onRetry={noop}
      profileOptions={[]}
      profilesView={{ kind: "ready", options: [] }}
      singlePaymentText=""
      split={{
        blocker,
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
          onStart,
        },
      }}
      timezone="America/Sao_Paulo"
    />
  );
}

function timeField(): HTMLInputElement {
  return screen.getByRole("textbox", { name: "Hora" }) as HTMLInputElement;
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-03T15:00:00Z"),
    toFake: ["Date"],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("data e ajustes fechados com um erro dentro", () => {
  it.each([
    [
      "o desconto maior que o subtotal",
      formFieldKeys.adjustments,
      "O total de descontos não pode ser maior que o subtotal.",
    ],
    ["o valor de um ajuste", adjustmentFieldKey("a1"), "Informe o valor."],
  ])("abre a seção para mostrar o erro: %s", async (_, key, message) => {
    const user = userEvent.setup();
    const form = baseForm({ adjustments: [adjustment("discount")] });
    const view = render(<Section initial={form} />);
    await user.click(screen.getByRole("button", CLOSE_EXTRAS));
    expect(
      screen.queryByRole("button", { name: "Remover ajuste 1" })
    ).toBeNull();

    view.rerender(<Section errors={{ [key]: message }} initial={form} />);

    expect(await screen.findByText(message)).toBeTruthy();
  });
});

describe("os campos de data e ajuste", () => {
  it("o acréscimo pode ser informado em percentual", async () => {
    const user = userEvent.setup();
    render(
      <Section initial={baseForm({ adjustments: [adjustment("surcharge")] })} />
    );
    await user.click(screen.getByRole("combobox", { name: "Como informar" }));

    expect(
      await screen.findByRole("option", { name: "Percentual (%)" })
    ).toBeTruthy();
  });

  // the calendar is queried by its labels: a role query over a month of buttons is slow enough to time out on CI
  it("escolher outro dia mantém a hora digitada", async () => {
    const user = userEvent.setup();
    render(
      <Section
        initial={baseForm({
          occurredAtLocal: joinSaleDate("2026-11-02", "09:15"),
        })}
      />
    );
    await user.click(screen.getByLabelText("Dia, 02/11/2026"));
    await user.click(
      await screen.findByLabelText(NOVEMBER_FIRST, {}, { timeout: 10_000 })
    );

    expect(screen.getByLabelText("Dia, 01/11/2026")).toBeTruthy();
    expect(timeField().value).toBe("09:15");
  }, 20_000);

  it("Usar agora limpa a data e deixa o foco no campo Dia", async () => {
    const user = userEvent.setup();
    render(
      <Section
        initial={baseForm({
          occurredAtLocal: joinSaleDate("2026-11-02", "09:15"),
        })}
      />
    );
    await user.click(screen.getByRole("button", { name: "Usar agora" }));

    expect(screen.queryByRole("button", { name: "Usar agora" })).toBeNull();
    expect(timeField().value).toBe("");
    expect(document.activeElement?.id).toBe("sale-occurred-day");
  });

  it("uma venda que já tem data abre com os campos à mostra", () => {
    render(
      <Section
        initial={baseForm({
          occurredAtLocal: joinSaleDate("2026-11-02", "09:15"),
        })}
      />
    );
    expect(screen.getByRole("button", CLOSE_EXTRAS)).toBeTruthy();
    expect(screen.queryByRole("button", OPEN_EXTRAS)).toBeNull();
  });
});

describe("Dividir pagamento desligado", () => {
  it("diz o motivo e o toque não divide", async () => {
    const onStart = vi.fn();
    const blocker = "Adicione um item para dividir o pagamento.";
    const user = userEvent.setup();
    render(
      <Section blocker={blocker} initial={baseForm()} onStart={onStart} />
    );
    expect(screen.getByText(blocker)).toBeTruthy();

    await user.click(screen.getByRole("button", SPLIT_BUTTON));

    expect(onStart).not.toHaveBeenCalled();
  });
});
