// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createBlankSaleForm,
  type SaleFormState,
  type SplitEvaluation,
  selectPaymentMethod,
  selectSecondPaymentMethod,
  setFirstPartAmount,
  startSplit,
} from "./sale-form-model";
import { PaymentSection } from "./sale-payment-section";
import {
  changeText,
  SPLIT_TOTAL_CHANGED_MESSAGE,
  type SplitBalance,
} from "./sale-split-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const CHANGE = changeText(1000n);
const ADJUST_LABEL = "Ajustar para R$ 50,00";

function splitForm(second: { amount?: string } = {}): SaleFormState {
  let form = startSplit(
    selectPaymentMethod(
      createBlankSaleForm(() => "d1"),
      "cash"
    )
  );
  form = selectSecondPaymentMethod(form, "pix");
  if (form.split === null) {
    throw new Error("split expected");
  }
  return {
    ...form,
    split: {
      ...form.split,
      firstAmount: "60,00",
      second: { ...form.split.second, amount: second.amount ?? null },
    },
  };
}

function balanceOf(
  kind: SplitBalance["kind"],
  extra: Partial<SplitBalance> = {}
): SplitBalance {
  return {
    action: null,
    cashAdjust: null,
    difference: 0n,
    hint: null,
    kind,
    second: 4000n,
    text: kind === "closed" ? "Fechou: R$ 90,00" : "Passou R$ 10,00",
    ...extra,
  };
}

const OVER_IN_CASH = balanceOf("over", {
  cashAdjust: {
    amount: 5000n,
    change: 1000n,
    label: ADJUST_LABEL,
    part: 1,
  },
});

function evaluationOf(
  balance: SplitBalance,
  totalChangedNotice: string | null
): SplitEvaluation {
  return {
    balance,
    feesTotal: null,
    mismatchKey: null,
    partPreviews: [null, null],
    parts: [
      {
        amountText: null,
        methodText: "Dinheiro",
        support: null,
        title: "Dinheiro",
      },
      { amountText: null, methodText: "Pix", support: null, title: "Pix" },
    ],
    totalChangedNotice,
  };
}

interface SectionProps {
  balance?: SplitBalance;
  initial: SaleFormState;
  notice?: string | null;
}

/**
 * The page's part that matters here: it keeps the typed parts. Adjusting the cash part closes the total, and "O carrinho
 * mudou" stands for an item added outside the section, which opens the difference again.
 */
function Section({
  balance: initialBalance = balanceOf("closed"),
  initial,
  notice = null,
}: SectionProps) {
  const [form, setForm] = useState(initial);
  const [balance, setBalance] = useState(initialBalance);
  const handleFirstAmount = useCallback((value: string) => {
    setForm((current) => setFirstPartAmount(current, value, null));
    setBalance(balanceOf("closed"));
  }, []);
  const handleFirstMethod = useCallback(
    (value: string) =>
      setForm((current) => selectPaymentMethod(current, value as "pix")),
    []
  );
  const handleCartChange = useCallback(
    () => setBalance(balanceOf("short", { text: "Falta R$ 5,00" })),
    []
  );
  return (
    <>
      <button onClick={handleCartChange} type="button">
        O carrinho mudou
      </button>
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
        onMethodChange={handleFirstMethod}
        onProfileChange={noop}
        onRemoveAdjustment={noop}
        onRetry={noop}
        profileOptions={[{ id: "p1", label: "Maquininha" }]}
        profilesView={{ kind: "ready", options: [] }}
        singlePaymentText=""
        split={{
          blocker: null,
          evaluation: evaluationOf(balance, notice),
          handlers: {
            onAcknowledgeSecondReview: noop,
            onAction: noop,
            onEnd: noop,
            onFirstAmountChange: handleFirstAmount,
            onSecondAmountChange: noop,
            onSecondAnticipationChange: noop,
            onSecondInstallmentPlanChange: noop,
            onSecondInstallmentsChange: noop,
            onSecondMethodChange: noop,
            onSecondProfileChange: noop,
            onStart: noop,
          },
        }}
        timezone="America/Sao_Paulo"
      />
    </>
  );
}

function part(ordinal: 1 | 2) {
  return within(screen.getByRole("group", { name: `Parte ${ordinal}` }));
}

function amountOf(ordinal: 1 | 2): string {
  return (
    part(ordinal).getByRole("textbox", { name: "Valor" }) as HTMLInputElement
  ).value;
}

afterEach(cleanup);

describe("as duas partes do pagamento", () => {
  it("a parte 2 sem valor digitado mostra o restante", () => {
    render(<Section initial={splitForm()} />);
    expect(amountOf(2)).toBe("40,00");
    expect(part(2).getByText("O restante")).toBeTruthy();
  });

  it("a parte 2 com valor digitado não se diz O restante", () => {
    render(<Section initial={splitForm({ amount: "30,00" })} />);
    expect(amountOf(2)).toBe("30,00");
    expect(screen.queryByText("O restante")).toBeNull();
  });

  it("a parte também oferece Não informar como forma de receber", async () => {
    const user = userEvent.setup();
    render(<Section initial={splitForm()} />);

    await user.click(
      part(2).getByRole("combobox", { name: "Forma de receber" })
    );

    expect(
      await screen.findByRole("option", { name: "Não informar" })
    ).toBeTruthy();
  });

  it("sem forma escolhida, o aviso da parte não oferece o botão de revisar", () => {
    const form = splitForm();
    if (form.split === null) {
      throw new Error("split expected");
    }
    const notice = "A forma de receber saiu da lista. Escolha outra.";
    render(
      <Section
        initial={{
          ...form,
          split: {
            ...form.split,
            second: {
              ...form.split.second,
              profile: {
                choice: "",
                reviewNotice: notice,
                seenVersion: null,
              },
            },
          },
        }}
      />
    );
    expect(part(2).getByText(notice)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Revisei a prévia da parte 2" })
    ).toBeNull();
  });
});

describe("o troco da parte em dinheiro", () => {
  async function adjust(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: ADJUST_LABEL }));
    expect(amountOf(1)).toBe("50,00");
    expect(part(1).getByText(CHANGE)).toBeTruthy();
  }

  it("some quando a parte deixa de ser em dinheiro", async () => {
    const user = userEvent.setup();
    render(<Section balance={OVER_IN_CASH} initial={splitForm()} />);
    await adjust(user);

    await user.click(part(1).getByRole("combobox", { name: "Método" }));
    await user.click(await screen.findByRole("option", { name: "Pix" }));

    await waitFor(() => expect(screen.queryByText(CHANGE)).toBeNull());
  });

  it("some quando as partes deixam de fechar o total", async () => {
    const user = userEvent.setup();
    render(<Section balance={OVER_IN_CASH} initial={splitForm()} />);
    await adjust(user);

    await user.click(screen.getByRole("button", { name: "O carrinho mudou" }));

    expect(screen.queryByText(CHANGE)).toBeNull();
  });
});

describe("o aviso de que o total mudou", () => {
  it("aparece na tela enquanto falta fechar, e não quando fechou", async () => {
    const user = userEvent.setup();
    render(
      <Section
        initial={splitForm({ amount: "30,00" })}
        notice={SPLIT_TOTAL_CHANGED_MESSAGE}
      />
    );
    expect(screen.queryByText(SPLIT_TOTAL_CHANGED_MESSAGE)).toBeNull();

    await user.click(screen.getByRole("button", { name: "O carrinho mudou" }));

    expect(screen.getByText(SPLIT_TOTAL_CHANGED_MESSAGE)).toBeTruthy();
  });
});

describe("voltar a um pagamento só", () => {
  const END = { name: "Voltar a um pagamento só" };
  const KEEP = { name: "Manter as duas partes" };

  it("o foco vai à resposta que mantém as partes e volta ao botão", async () => {
    const user = userEvent.setup();
    render(<Section initial={splitForm()} />);

    await user.click(screen.getByRole("button", END));
    await waitFor(() =>
      expect(document.activeElement?.id).toBe("sale-split-end-keep")
    );

    await user.click(screen.getByRole("button", KEEP));
    await waitFor(() =>
      expect(document.activeElement?.id).toBe("sale-split-end")
    );
  });
});

describe("a tecla do método de pagamento", () => {
  it("leva o foco ao método escolhido", async () => {
    const user = userEvent.setup();
    render(
      <Section
        initial={selectPaymentMethod(
          createBlankSaleForm(() => "d1"),
          "cash"
        )}
      />
    );
    const radios = screen.getAllByRole("radio");
    const first = radios[0] as HTMLElement;
    first.focus();

    await user.keyboard("2");

    const second = radios[1] as HTMLElement;
    expect(second.getAttribute("aria-keyshortcuts")).toBe("2");
    expect(document.activeElement?.id).toBe(second.id);
    expect(second.getAttribute("aria-checked")).toBe("true");
  });
});
