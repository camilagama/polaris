// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type CatalogView,
  createBlankSaleForm,
  selectPaymentMethod,
  type SaleFormState,
  type SaleMethod,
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

const FAILED: CatalogView = {
  kind: "error",
  message: "Não foi possível carregar as formas de receber.",
};
const LOADING: CatalogView = {
  kind: "loading",
  message: "Carregando as formas de receber.",
};
const READY: CatalogView = { kind: "ready", options: [] };

let setView: (view: CatalogView) => void = noop;
let retries = 0;

function Harness({ initial }: { initial: CatalogView }) {
  const [view, update] = useState(initial);
  const [form, setForm] = useState<SaleFormState>(() =>
    selectPaymentMethod(
      createBlankSaleForm(() => "d1"),
      "pix"
    )
  );
  setView = update;
  const handleMethod = useCallback((method: string) => {
    setForm((current) =>
      selectPaymentMethod(current, method as SaleMethod | "")
    );
  }, []);
  const handleRetry = useCallback(() => {
    retries += 1;
    update(LOADING);
  }, []);
  return (
    <>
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
        onMethodChange={handleMethod}
        onProfileChange={noop}
        onRemoveAdjustment={noop}
        onRetry={handleRetry}
        profileOptions={[]}
        profilesView={view}
        singlePaymentText="Um pagamento só."
        split={NO_SPLIT}
        timezone="America/Sao_Paulo"
      />
      <output data-testid="method">{form.payment.method}</output>
    </>
  );
}

function focusRetry(): HTMLElement {
  const retry = screen.getByRole("button", { name: "Tentar novamente" });
  retry.focus();
  fireEvent.focus(retry);
  return retry;
}

function title(): HTMLElement {
  return screen.getByRole("heading", { name: "Pagamento" });
}

afterEach(() => {
  cleanup();
  retries = 0;
});

describe("Tentar novamente das formas de receber, em Vender", () => {
  it("leva o foco ao título Pagamento durante a leitura e o deixa lá quando as formas aparecem", () => {
    render(<Harness initial={FAILED} />);
    const retry = focusRetry();
    fireEvent.click(retry);
    expect(retries).toBe(1);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(document.activeElement).toBe(title());
    act(() => setView(READY));
    expect(document.activeElement).toBe(title());
  });

  it("deixa o foco no título quando a leitura falha de novo", () => {
    render(<Harness initial={FAILED} />);
    fireEvent.click(focusRetry());
    expect(document.activeElement).toBe(title());
    act(() => setView(FAILED));
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
    expect(document.activeElement).toBe(title());
  });

  it("não tira o foco de outro campo da venda para onde a pessoa já foi", () => {
    render(<Harness initial={FAILED} />);
    const retry = focusRetry();
    const radio = screen.getAllByRole("radio")[0] as HTMLElement;
    radio.focus();
    fireEvent.blur(retry);
    fireEvent.focus(radio);
    fireEvent.click(retry);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(document.activeElement).toBe(radio);
  });

  it("não leva o foco ao título quando a pessoa saiu do botão para área nenhuma antes de ele sumir", () => {
    render(<Harness initial={FAILED} />);
    const retry = focusRetry();
    retry.blur();
    fireEvent.blur(retry);
    fireEvent.click(retry);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("abrir a venda com as formas em erro, ou carregando, não leva o foco ao título", () => {
    const { unmount } = render(<Harness initial={FAILED} />);
    expect(document.activeElement).toBe(document.body);
    act(() => setView(LOADING));
    expect(document.activeElement).toBe(document.body);
    unmount();
    render(<Harness initial={LOADING} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("o título aceita o foco e a escolha da forma de receber não muda com a releitura", () => {
    render(<Harness initial={FAILED} />);
    expect(title().getAttribute("tabindex")).toBe("-1");
    expect(screen.getByTestId("method").textContent).toBe("pix");
    fireEvent.click(focusRetry());
    act(() => setView(READY));
    expect(screen.getByTestId("method").textContent).toBe("pix");
  });
});
