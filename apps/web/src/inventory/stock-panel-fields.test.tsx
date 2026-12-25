// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  costSummaryText,
  MAX_COST_TEXT_LENGTH,
  type StockAction,
  type StockCommandState,
  type StockDraft,
  type StockFieldName,
  startStockCommand,
  stockConsequence,
  stockSummary,
  validateStockDraft,
  WRITE_OFF_REASONS,
} from "./stock-command-model";
import { Confirmation, EditFields, stockFieldId } from "./stock-panel-fields";
import type { StockTarget } from "./stock-target";

const TODAY = "2026-11-03";
const COST_LABEL = /^Custo de cada unidade/;
const NOTE_LABEL = /^Observação/;
const DATE_NAME = /^Data,/;

const target: StockTarget = {
  archived: false,
  movingAverageCost: "12.000000",
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "variant-1",
  variantText: "Azul / M",
  version: 3,
};

const unknownCost: StockTarget = { ...target, movingAverageCost: null };
const unavailableCost: StockTarget = {
  ...target,
  costUnavailable: true,
  movingAverageCost: null,
};

type Edits = Readonly<Record<string, string>>;

function stateOf(
  action: StockAction,
  from: StockTarget = target,
  edits: Edits = {}
): StockCommandState {
  const state = startStockCommand(action, from, TODAY);
  return { ...state, draft: { ...state.draft, ...edits } as StockDraft };
}

interface ShowOptions {
  disabled?: boolean;
  errors?: Partial<Record<StockFieldName, string>>;
}

function show(
  state: StockCommandState,
  { disabled = false, errors = {} }: ShowOptions = {}
) {
  const onChange = vi.fn();
  const view = render(
    <EditFields
      disabled={disabled}
      errors={errors}
      onChange={onChange}
      prefix="t"
      state={state}
    />
  );
  return { ...view, onChange };
}

function showConfirmation(state: StockCommandState) {
  return render(<Confirmation state={state} />);
}

const button = (name: string) => screen.getByRole("button", { name });
const isOff = (element: HTMLElement) =>
  element instanceof HTMLButtonElement &&
  (element.disabled || element.getAttribute("aria-disabled") === "true");
const dateButton = () => screen.getByRole("button", { name: DATE_NAME });
const queryDateButton = () => screen.queryByRole("button", { name: DATE_NAME });

afterEach(cleanup);

describe("o id de cada campo do movimento de estoque", () => {
  it("é o prefixo e o sufixo de cada um dos 7 campos", () => {
    const fields: StockFieldName[] = [
      "occurredOn",
      "physicalQuantity",
      "quantity",
      "reasonCode",
      "reasonNote",
      "unitCost",
      "valuationUnitCost",
    ];
    expect(fields.map((field) => stockFieldId("t", field))).toEqual([
      "t-date",
      "t-physical",
      "t-quantity",
      "t-reason",
      "t-note",
      "t-unit-cost",
      "t-valuation",
    ]);
  });

  it("é o id do controle de dentro do painel, que é por onde a página leva o foco ao primeiro campo inválido", () => {
    const received = show(stateOf("receive"));
    expect(screen.getByLabelText("Quantidade recebida").id).toBe("t-quantity");
    expect(screen.getByLabelText(COST_LABEL).id).toBe("t-unit-cost");
    expect(dateButton().id).toBe(stockFieldId("t", "occurredOn"));
    received.unmount();

    const counted = show(stateOf("count", unknownCost));
    expect(screen.getByLabelText("Quantidade contada").id).toBe("t-physical");
    expect(screen.getByLabelText(COST_LABEL).id).toBe("t-valuation");
    counted.unmount();

    const informed = show(stateOf("cost", unknownCost));
    expect(screen.getByLabelText(COST_LABEL).id).toBe("t-valuation");
    informed.unmount();

    show(stateOf("write_off"));
    expect(screen.getByRole("combobox", { name: "Motivo da baixa" }).id).toBe(
      "t-reason"
    );
    expect(screen.getByLabelText(NOTE_LABEL).id).toBe("t-note");
  });
});

describe("os campos de receber", () => {
  it("são a quantidade (começa em 1), o custo de cada unidade e a data", () => {
    show(stateOf("receive"));
    const quantity = screen.getByLabelText<HTMLInputElement>(
      "Quantidade recebida"
    );
    expect(quantity.value).toBe("1");
    const cost = screen.getByLabelText<HTMLInputElement>(COST_LABEL);
    expect(cost.getAttribute("inputmode")).toBe("decimal");
    expect(cost.maxLength).toBe(MAX_COST_TEXT_LENGTH);
    expect(cost.placeholder).toBe("Ex.: 12,50");
    expect(
      screen.getByText(
        "Em reais, por unidade. Obrigatório: alimenta o custo médio."
      )
    ).toBeTruthy();
    expect(cost.closest("[data-slot='input-group']")?.textContent).toContain(
      "R$"
    );
    expect(dateButton()).toBeTruthy();
    expect(screen.queryByText("Opcional")).toBeNull();
    expect(screen.queryByLabelText("Quantidade contada")).toBeNull();
    expect(screen.queryByLabelText("Quantidade a baixar")).toBeNull();
  });

  it("as duas dicas ligam as duas últimas palavras com espaço sem quebra, para a última linha nunca ficar com uma só", () => {
    show(stateOf("receive"));
    const hintText = (field: StockFieldName) =>
      document.getElementById(`${stockFieldId("t", field)}-hint`)?.textContent;
    expect(hintText("unitCost")?.endsWith("custo\u00a0médio.")).toBe(true);
    expect(hintText("occurredOn")?.endsWith("da\u00a0loja.")).toBe(true);
  });

  it("digitar no custo diz unitCost e digitar na quantidade diz quantity", () => {
    const { onChange } = show(stateOf("receive"));
    fireEvent.change(screen.getByLabelText(COST_LABEL), {
      target: { value: "12,5" },
    });
    expect(onChange).toHaveBeenLastCalledWith("unitCost", "12,5");
    fireEvent.change(screen.getByLabelText("Quantidade recebida"), {
      target: { value: "7" },
    });
    expect(onChange).toHaveBeenLastCalledWith("quantity", "7");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("tem o − desligado em 1 (o mínimo) e ligado em 2, e o + com a quantidade vazia põe 1", () => {
    const atOne = show(stateOf("receive", target, { quantity: "1" }));
    expect(isOff(button("Menos uma unidade"))).toBe(true);
    atOne.unmount();

    const atTwo = show(stateOf("receive", target, { quantity: "2" }));
    expect(isOff(button("Menos uma unidade"))).toBe(false);
    fireEvent.click(button("Menos uma unidade"));
    expect(atTwo.onChange).toHaveBeenLastCalledWith("quantity", "1");
    atTwo.unmount();

    const empty = show(stateOf("receive", target, { quantity: "" }));
    fireEvent.click(button("Mais uma unidade"));
    expect(empty.onChange).toHaveBeenLastCalledWith("quantity", "1");
  });
});

describe("os campos de contar", () => {
  it("são a quantidade contada com o saldo no sistema na dica e a data", () => {
    show(stateOf("count"));
    expect(screen.getByLabelText("Quantidade contada")).toBeTruthy();
    expect(
      screen.getByText(
        "Saldo no sistema: 26 unidades. Informe o que você contou."
      )
    ).toBeTruthy();
    expect(dateButton()).toBeTruthy();
  });

  it("tem o mínimo 0: o − está ligado em 1 e desligado em 0", () => {
    const atOne = show(stateOf("count", target, { physicalQuantity: "1" }));
    expect(isOff(button("Menos uma unidade"))).toBe(false);
    fireEvent.click(button("Menos uma unidade"));
    expect(atOne.onChange).toHaveBeenLastCalledWith("physicalQuantity", "0");
    atOne.unmount();

    show(stateOf("count", target, { physicalQuantity: "0" }));
    expect(isOff(button("Menos uma unidade"))).toBe(true);
  });

  it("digitar na quantidade diz physicalQuantity", () => {
    const { onChange } = show(stateOf("count"));
    fireEvent.change(screen.getByLabelText("Quantidade contada"), {
      target: { value: "20" },
    });
    expect(onChange).toHaveBeenLastCalledWith("physicalQuantity", "20");
  });

  it("pede o custo (com Opcional) só enquanto o custo médio é desconhecido", () => {
    const unknown = show(stateOf("count", unknownCost));
    const cost = screen.getByLabelText<HTMLInputElement>(COST_LABEL);
    expect(within(fieldOf(cost)).queryByText("Opcional")).not.toBeNull();
    fireEvent.change(cost, { target: { value: "9,9" } });
    expect(unknown.onChange).toHaveBeenLastCalledWith(
      "valuationUnitCost",
      "9,9"
    );
    unknown.unmount();

    const known = show(stateOf("count", target));
    expect(screen.queryByLabelText(COST_LABEL)).toBeNull();
    known.unmount();

    show(stateOf("count", unavailableCost));
    expect(screen.queryByLabelText(COST_LABEL)).toBeNull();
  });
});

describe("os campos de informar custo", () => {
  it("dizem as unidades que o custo cobre, a dica de que não edita e não têm data", () => {
    const view = show(stateOf("cost", unknownCost));
    expect(
      screen.getByText("Para as 26 unidades que você tem agora.")
    ).toBeTruthy();
    expect(screen.getByText("Não dá para editar depois.")).toBeTruthy();
    const cost = screen.getByLabelText<HTMLInputElement>(COST_LABEL);
    expect(cost.placeholder).toBe("Ex.: 12,50");
    expect(queryDateButton()).toBeNull();
    expect(view.container.querySelector("#t-date")).toBeNull();
    fireEvent.change(cost, { target: { value: "8" } });
    expect(view.onChange).toHaveBeenLastCalledWith("valuationUnitCost", "8");
  });

  it("falam de uma unidade no singular", () => {
    show(stateOf("cost", { ...unknownCost, quantity: 1 }));
    expect(screen.getByText("Para a unidade que você tem agora.")).toBeTruthy();
  });
});

function fieldOf(control: HTMLElement) {
  const field = control.closest("[data-slot='field']");
  if (!(field instanceof HTMLElement)) {
    throw new Error("o controle não está dentro de um Field");
  }
  return field;
}

const noteField = () => fieldOf(screen.getByLabelText(NOTE_LABEL));

describe("os campos de baixar", () => {
  it("são a quantidade com o saldo atual na dica, o motivo, a observação e a data", () => {
    show(stateOf("write_off"));
    expect(screen.getByLabelText("Quantidade a baixar")).toBeTruthy();
    expect(screen.getByText("Saldo atual: 26 unidades.")).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "Motivo da baixa" })
    ).toBeTruthy();
    expect(screen.getByLabelText(NOTE_LABEL)).toBeTruthy();
    expect(dateButton()).toBeTruthy();
  });

  it("tem o − desligado em 1 e digitar na quantidade diz quantity", () => {
    const view = show(stateOf("write_off", target, { quantity: "1" }));
    expect(isOff(button("Menos uma unidade"))).toBe(true);
    fireEvent.change(screen.getByLabelText("Quantidade a baixar"), {
      target: { value: "3" },
    });
    expect(view.onChange).toHaveBeenLastCalledWith("quantity", "3");
  });

  it("lista os 6 motivos na ordem do modelo e escolher um diz reasonCode", async () => {
    const user = userEvent.setup();
    const { onChange } = show(stateOf("write_off"));
    await user.click(screen.getByRole("combobox", { name: "Motivo da baixa" }));
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(
      WRITE_OFF_REASONS.map(([, label]) => label)
    );
    expect(options).toHaveLength(6);
    const [pickedCode, pickedLabel] = WRITE_OFF_REASONS[2] ?? ["", ""];
    await user.click(screen.getByRole("option", { name: pickedLabel }));
    expect(onChange).toHaveBeenLastCalledWith("reasonCode", pickedCode);
  });

  it("deixa a observação opcional e sem dica em qualquer motivo menos Outro", () => {
    for (const [code] of WRITE_OFF_REASONS) {
      if (code === "other") {
        continue;
      }
      const view = show(stateOf("write_off", target, { reasonCode: code }));
      expect(within(noteField()).queryByText("Opcional"), code).not.toBeNull();
      expect(screen.queryByText("Diga o motivo."), code).toBeNull();
      view.unmount();
    }
    const empty = show(stateOf("write_off"));
    expect(screen.queryByText("Diga o motivo.")).toBeNull();
    empty.unmount();
  });

  it("no motivo Outro a observação perde o Opcional e ganha Diga o motivo.", () => {
    show(stateOf("write_off", target, { reasonCode: "other" }));
    expect(within(noteField()).queryByText("Opcional")).toBeNull();
    expect(within(noteField()).getByText("Diga o motivo.")).toBeTruthy();
  });

  it("digitar na observação diz reasonNote", () => {
    const { onChange } = show(stateOf("write_off"));
    fireEvent.change(screen.getByLabelText(NOTE_LABEL), {
      target: { value: "caixa molhada" },
    });
    expect(onChange).toHaveBeenLastCalledWith("reasonNote", "caixa molhada");
  });
});

describe("os erros dos campos", () => {
  const MESSAGE = "Mensagem do campo.";

  function expectMarked(control: HTMLElement, id: string) {
    expect(control.getAttribute("aria-invalid")).toBe("true");
    expect(control.getAttribute("aria-describedby")?.split(" ")).toContain(
      `${id}-error`
    );
    const alert = document.getElementById(`${id}-error`);
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.textContent).toBe(MESSAGE);
  }

  function expectClean(control: HTMLElement, id: string) {
    expect(control.hasAttribute("aria-invalid")).toBe(false);
    expect(
      control.getAttribute("aria-describedby")?.split(" ") ?? []
    ).not.toContain(`${id}-error`);
    expect(screen.queryByRole("alert")).toBeNull();
  }

  interface ErrorCase {
    action: StockAction;
    control: () => HTMLElement;
    field: StockFieldName;
    from: StockTarget;
  }

  const byLabel = (label: string | RegExp) => () =>
    screen.getByLabelText(label);
  const cases: ErrorCase[] = [
    {
      action: "receive",
      control: byLabel("Quantidade recebida"),
      field: "quantity",
      from: target,
    },
    {
      action: "receive",
      control: byLabel(COST_LABEL),
      field: "unitCost",
      from: target,
    },
    {
      action: "count",
      control: byLabel("Quantidade contada"),
      field: "physicalQuantity",
      from: target,
    },
    {
      action: "count",
      control: byLabel(COST_LABEL),
      field: "valuationUnitCost",
      from: unknownCost,
    },
    {
      action: "cost",
      control: byLabel(COST_LABEL),
      field: "valuationUnitCost",
      from: unknownCost,
    },
    {
      action: "write_off",
      control: byLabel("Quantidade a baixar"),
      field: "quantity",
      from: target,
    },
    {
      action: "write_off",
      control: () => screen.getByRole("combobox", { name: "Motivo da baixa" }),
      field: "reasonCode",
      from: target,
    },
    {
      action: "write_off",
      control: byLabel(NOTE_LABEL),
      field: "reasonNote",
      from: target,
    },
  ];

  it.each(cases)(
    "$action: o erro de $field vai para o controle desse campo e a mensagem fica num alerta",
    ({ action, control, field, from }) => {
      show(stateOf(action, from), { errors: { [field]: MESSAGE } });
      expectMarked(control(), stockFieldId("t", field));
      expect(screen.getAllByRole("alert")).toHaveLength(1);
    }
  );

  it.each(cases)(
    "$action: sem erro, o controle de $field não é marcado",
    ({ action, control, field, from }) => {
      show(stateOf(action, from));
      expectClean(control(), stockFieldId("t", field));
    }
  );

  it("marcam a data, que tem o id do erro no botão", () => {
    show(stateOf("receive"), { errors: { occurredOn: MESSAGE } });
    const date = dateButton();
    expect(date.getAttribute("aria-invalid")).toBe("true");
    const errorId = date.getAttribute("aria-describedby")?.split(" ")[0] ?? "";
    expect(document.getElementById(errorId)?.getAttribute("role")).toBe(
      "alert"
    );
    expect(document.getElementById(errorId)?.textContent).toBe(MESSAGE);
  });

  it("não marcam a data quando não há erro", () => {
    show(stateOf("receive"));
    expect(dateButton().hasAttribute("aria-invalid")).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("o painel desligado", () => {
  const reasonButton = () =>
    screen.getByRole<HTMLButtonElement>("combobox", {
      name: "Motivo da baixa",
    });

  it("desliga o motivo da baixa, a observação e a data", () => {
    show(stateOf("write_off"), { disabled: true });
    expect(reasonButton().disabled).toBe(true);
    expect(
      screen.getByLabelText<HTMLTextAreaElement>(NOTE_LABEL).disabled
    ).toBe(true);
    expect(isOff(dateButton())).toBe(true);
  });

  it("deixa os três ligados quando o painel está ligado", () => {
    show(stateOf("write_off"));
    expect(reasonButton().disabled).toBe(false);
    expect(
      screen.getByLabelText<HTMLTextAreaElement>(NOTE_LABEL).disabled
    ).toBe(false);
    expect(isOff(dateButton())).toBe(false);
  });
});

describe("a confirmação do movimento", () => {
  const plain = (text: string | null | undefined) =>
    (text ?? "").replaceAll("\u00a0", " ");

  function rowsOf(container: HTMLElement) {
    return [...container.querySelectorAll("dl > div")].map((row) => [
      plain(row.querySelector("dt")?.textContent),
      plain(row.querySelector("dd")?.textContent),
    ]);
  }

  function summaryOf(state: StockCommandState) {
    const { body } = validateStockDraft(state.draft, state.target, state.today);
    if (body === null) {
      throw new Error("o rascunho do caso é inválido");
    }
    return stockSummary(body, state.target).map((line) => [
      plain(line.label),
      plain(line.value),
    ]);
  }

  it("não aparece com o rascunho inválido", () => {
    const { container } = showConfirmation(
      stateOf("receive", target, { unitCost: "" })
    );
    expect(container.firstChild).toBeNull();
  });

  it("de receber lista a variante, a quantidade, o custo, a data e o saldo, e diz a consequência", () => {
    const state = stateOf("receive", target, {
      quantity: "2",
      unitCost: "12,50",
    });
    const { container } = showConfirmation(state);
    const rows = rowsOf(container);
    expect(rows).toEqual(summaryOf(state));
    expect(rows.map(([label]) => label).slice(0, 6)).toEqual([
      "Variante",
      "Quantidade recebida",
      "Custo unitário",
      "Total da entrada",
      "Data do recebimento",
      "Saldo depois",
    ]);
    expect(rows[0]?.[1]).toBe(`${target.productName} · ${target.variantText}`);
    expect(plain(screen.getByRole("status").textContent)).toBe(
      plain(stockConsequence("receive"))
    );
  });

  it("de contar lista a quantidade contada, o saldo no sistema e a diferença", () => {
    const state = stateOf("count", target, { physicalQuantity: "20" });
    const { container } = showConfirmation(state);
    const rows = rowsOf(container);
    expect(rows).toEqual(summaryOf(state));
    expect(rows.map(([label]) => label)).toEqual([
      "Variante",
      "Quantidade contada",
      "Saldo no sistema",
      "Diferença",
      "Data da contagem",
    ]);
    expect(plain(screen.getByRole("status").textContent)).toBe(
      plain(stockConsequence("count"))
    );
  });

  it("de baixar lista a quantidade baixada, o motivo e a observação", () => {
    const state = stateOf("write_off", target, {
      quantity: "2",
      reasonCode: "damaged",
      reasonNote: "caixa molhada",
    });
    const { container } = showConfirmation(state);
    const rows = rowsOf(container);
    expect(rows).toEqual(summaryOf(state));
    expect(rows.map(([label]) => label)).toEqual([
      "Variante",
      "Quantidade baixada",
      "Motivo",
      "Observação",
      "Data da baixa",
      "Saldo depois",
    ]);
    expect(rows[2]?.[1]).toBe("Avariado");
    expect(rows[3]?.[1]).toBe("caixa molhada");
    expect(plain(screen.getByRole("status").textContent)).toBe(
      plain(stockConsequence("write_off"))
    );
  });

  it("de informar custo é só o aviso com o custo e vale também para as próximas vendas, sem a lista", () => {
    const state = stateOf("cost", unknownCost, { valuationUnitCost: "12,50" });
    const { body } = validateStockDraft(state.draft, state.target, state.today);
    expect(body).toMatchObject({ action: "cost" });
    const { container } = showConfirmation(state);
    expect(container.querySelector("dl")).toBeNull();
    const summary = body?.action === "cost" ? costSummaryText(body) : "";
    expect(summary).not.toBe("");
    expect(plain(screen.getByRole("status").textContent)).toBe(
      `${plain(summary)} Vale também para as próximas vendas.`
    );
  });
});
