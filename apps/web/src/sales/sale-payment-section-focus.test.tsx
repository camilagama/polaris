// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AdjustmentDraft,
  addAdjustment,
  type CatalogView,
  type ChoiceOption,
  createBlankSaleForm,
  MAX_SALE_ADJUSTMENTS,
  removeAdjustment,
  type SaleFormState,
  type SplitEvaluation,
  selectPaymentMethod,
  sharedProfileReview,
  startSplit,
} from "./sale-form-model";
import { PaymentSection } from "./sale-payment-section";
import type { SplitBalance } from "./sale-split-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const REMOVE_ADJUSTMENT = /^Remover ajuste/;
const NOTICE = "O perfil mudou. Confira a prévia.";
const PROFILES: readonly ChoiceOption[] = [{ id: "p1", label: "Maquininha" }];
const CATALOG: CatalogView = { kind: "ready", options: [] };

function reviewing(choice = "p1") {
  return { choice, reviewNotice: NOTICE, seenVersion: 1 };
}

function baseForm(): SaleFormState {
  let n = 0;
  return selectPaymentMethod(
    createBlankSaleForm(() => {
      n += 1;
      return `d${n}`;
    }),
    "pix"
  );
}

function splitForm(first: string, second: string): SaleFormState {
  const form = startSplit(baseForm());
  if (form.split === null) {
    throw new Error("split expected");
  }
  return {
    ...form,
    profile: reviewing(first),
    split: {
      ...form.split,
      second: {
        ...form.split.second,
        profile: reviewing(second),
      },
    },
  };
}

const ADD_TO_SECOND = {
  amount: 100n,
  kind: "add_to_second",
  label: "Pôr na parte 2",
} as const;
const TAKE_FROM_SECOND = {
  amount: 100n,
  kind: "take_from_second",
  label: "Tirar da parte 2",
} as const;

function balanceOf(
  kind: SplitBalance["kind"],
  cashAdjust: SplitBalance["cashAdjust"] = null,
  action: SplitBalance["action"] = ADD_TO_SECOND
): SplitBalance {
  return {
    action: kind === "closed" ? null : action,
    cashAdjust,
    difference: 0n,
    hint: null,
    kind,
    second: 0n,
    text: kind === "closed" ? "Fechou: R$ 100,00" : "Falta R$ 1,00",
  };
}

function evaluationOf(balance: SplitBalance): SplitEvaluation {
  return {
    balance,
    feesTotal: null,
    mismatchKey: null,
    partPreviews: [null, null],
    parts: [
      { support: null, title: "Pix" },
      { support: null, title: "Pix" },
    ],
    totalChangedNotice: null,
  } as unknown as SplitEvaluation;
}

function withoutSecondNotice(form: SaleFormState): SaleFormState {
  if (form.split === null) {
    return form;
  }
  const { second } = form.split;
  return {
    ...form,
    split: {
      ...form.split,
      second: {
        ...second,
        profile: { ...second.profile, reviewNotice: null },
      },
    },
  };
}

function Harness({
  initial,
  initialBalance = balanceOf("short"),
}: {
  initial: SaleFormState;
  initialBalance?: SplitBalance;
}) {
  const [form, setForm] = useState(initial);
  const [balance, setBalance] = useState(initialBalance);
  const clearFirst = useCallback(
    () =>
      setForm((current) => {
        const shared = sharedProfileReview(current);
        const first = {
          ...current,
          profile: { ...current.profile, reviewNotice: null },
        };
        return shared ? withoutSecondNotice(first) : first;
      }),
    []
  );
  const clearSecond = useCallback(
    () => setForm((current) => withoutSecondNotice(current)),
    []
  );
  const handleAction = useCallback(() => setBalance(balanceOf("closed")), []);
  const handleAdd = useCallback(
    () =>
      setForm((current) =>
        addAdjustment(current, `a${current.adjustments.length + 1}`)
      ),
    []
  );
  const handleRemove = useCallback(
    (draftId: string) =>
      setForm((current) => removeAdjustment(current, draftId)),
    []
  );
  return (
    <PaymentSection
      disabled={false}
      errors={{}}
      form={form}
      offline={false}
      onAcknowledgeReview={clearFirst}
      onAddAdjustment={handleAdd}
      onAdjustmentChange={noop}
      onAnticipationChange={noop}
      onDateChange={noop}
      onInstallmentPlanChange={noop}
      onInstallmentsChange={noop}
      onMethodChange={noop}
      onProfileChange={noop}
      onRemoveAdjustment={handleRemove}
      onRetry={noop}
      profileOptions={PROFILES}
      profilesView={CATALOG}
      singlePaymentText=""
      split={{
        blocker: null,
        evaluation: form.split === null ? null : evaluationOf(balance),
        handlers: {
          onAcknowledgeSecondReview: clearSecond,
          onAction: handleAction,
          onEnd: noop,
          onFirstAmountChange: handleAction,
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
  );
}

function press(name: string | RegExp): void {
  const button = screen.getByRole("button", { name });
  act(() => button.focus());
  fireEvent.click(button);
  if (document.activeElement === button) {
    act(() => button.blur());
  }
  act(() => {
    vi.runAllTimers();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Pagamento da venda, o foco depois de um botão que sai da página", () => {
  it("leva o foco a Forma de receber depois de Revisei a prévia atualizada", () => {
    const form = { ...baseForm(), profile: reviewing() };
    render(<Harness initial={form} />);
    press("Revisei a prévia atualizada");
    expect(document.activeElement).toBe(
      document.getElementById("sale-profile")
    );
  });

  it("leva o foco à Forma de receber da parte 2 depois de Revisei a prévia da parte 2", () => {
    const form = splitForm("p1", "p2");
    render(<Harness initial={form} />);
    press("Revisei a prévia da parte 2");
    expect(document.activeElement).toBe(
      document.getElementById("sale-part-2-profile")
    );
  });

  it("leva o foco à Forma de receber da parte 1 depois de Revisei a prévia da parte 1", () => {
    const form = splitForm("p1", "p2");
    render(<Harness initial={form} />);
    press("Revisei a prévia da parte 1");
    expect(document.activeElement).toBe(
      document.getElementById("sale-part-1-profile")
    );
  });

  it("leva o foco à Forma de receber da parte 1 depois de Revisei a prévia das duas partes", () => {
    const form = splitForm("p1", "p1");
    render(<Harness initial={form} />);
    press("Revisei a prévia das duas partes");
    expect(document.activeElement).toBe(
      document.getElementById("sale-part-1-profile")
    );
  });

  it("leva o foco à linha do fechamento depois do botão que fecha a diferença", () => {
    const form = splitForm("p1", "p2");
    render(<Harness initial={form} />);
    press("Pôr na parte 2");
    expect(screen.queryByRole("button", { name: "Pôr na parte 2" })).toBeNull();
    expect(document.activeElement).toBe(
      document.getElementById("sale-split-balance")
    );
  });

  it("leva o foco à linha do fechamento depois de Tirar da parte 2", () => {
    const form = splitForm("p1", "p2");
    render(
      <Harness
        initial={form}
        initialBalance={balanceOf("over", null, TAKE_FROM_SECOND)}
      />
    );
    press("Tirar da parte 2");
    expect(
      screen.queryByRole("button", { name: "Tirar da parte 2" })
    ).toBeNull();
    expect(document.activeElement).toBe(
      document.getElementById("sale-split-balance")
    );
  });

  it("leva o foco à linha do fechamento depois de Ajustar para", () => {
    const form = splitForm("p1", "p2");
    const adjust = {
      amount: 50n,
      change: 50n,
      label: "Ajustar para R$ 0,50",
      part: 1,
    } as const;
    render(
      <Harness initial={form} initialBalance={balanceOf("over", adjust)} />
    );
    press("Ajustar para R$ 0,50");
    expect(
      screen.queryByRole("button", { name: "Ajustar para R$ 0,50" })
    ).toBeNull();
    expect(document.activeElement).toBe(
      document.getElementById("sale-split-balance")
    );
  });

  describe("Remover ajuste", () => {
    function withAdjustments(count: number): SaleFormState {
      const form = baseForm();
      const adjustments: AdjustmentDraft[] = Array.from(
        { length: count },
        (_, index) => ({
          draftId: `a${index + 1}`,
          kind: "discount",
          value: "",
          valueType: "fixed",
        })
      );
      return { ...form, adjustments };
    }

    it("leva o foco a Adicionar ajuste mesmo com o teto de ajustes atingido", () => {
      render(<Harness initial={withAdjustments(MAX_SALE_ADJUSTMENTS)} />);
      expect(
        screen
          .getByRole("button", { name: "Adicionar ajuste" })
          .hasAttribute("disabled")
      ).toBe(true);
      press("Remover ajuste 7");
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Adicionar ajuste" })
      );
    });

    it.each([
      ["o único", 1, "Remover ajuste 1"],
      ["o do meio", 3, "Remover ajuste 2"],
      ["o último", 3, "Remover ajuste 3"],
    ])("leva o foco a Adicionar ajuste ao remover %s", (_, count, label) => {
      render(<Harness initial={withAdjustments(count)} />);
      press(label);
      expect(
        screen.queryAllByRole("button", { name: REMOVE_ADJUSTMENT })
      ).toHaveLength(count - 1);
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Adicionar ajuste" })
      );
    });
  });
});
