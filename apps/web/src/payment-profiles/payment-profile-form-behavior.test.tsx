// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MAX_EXPECTED_SETTLEMENT_DAYS } from "@polaris/domain/sales/payment-profile";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  blankFee,
  blankRule,
  type FeeDraft,
  NAME_ID,
  type RuleDraft,
  ruleFieldId,
} from "./payment-profile-draft";
import { PaymentProfileForm } from "./payment-profile-form";

const keepFocus = () => true;
const SLOW_FIND = { timeout: 10_000 };
const LONG_JOURNEY = 20_000;
const UNKNOWN_HINT =
  "Se você não sabe a taxa, deixe em Desconhecida. Não conta como zero.";
const SETTLEMENT_HINT = "Estimativa em dias. Não confirma o recebimento.";
const REASON_ID = "connection-required-dialog-text";
const FIXED_LABEL = "Valor fixo por pagamento";
const PERCENTAGE_LABEL = "Porcentagem sobre a venda";
const PROCESSING = "Taxa de processamento";
const ANTICIPATION = "Taxa de antecipação";
const INSTALLMENTS_LABEL = "Número de parcelas";
const SETTLEMENT_LABEL = "Cai na conta em quantos dias";
const REMOVE_RULE = /^Remover regra \d$/;

interface DrawOptions {
  confirmDuplicate?: boolean;
  editingName?: string | null;
  errors?: Record<string, string>;
  feedback?: string | null;
  name?: string;
  online?: boolean;
  pending?: boolean;
  rules?: RuleDraft[];
}

function rule(changes: Partial<RuleDraft> = {}): RuleDraft {
  return { ...blankRule(), ...changes };
}

function fee(changes: Partial<FeeDraft>): FeeDraft {
  return { ...blankFee(), ...changes };
}

function drawForm(options: DrawOptions = {}) {
  const handlers = {
    onAddRule: vi.fn(),
    onDismiss: vi.fn(),
    onNameChange: vi.fn(),
    onRemoveRule: vi.fn(),
    onSubmit: vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault()
    ),
    onUpdateRule: vi.fn(),
  };
  render(
    <PaymentProfileForm
      confirmDuplicate={options.confirmDuplicate ?? false}
      dirty={false}
      draft={{
        name: options.name ?? "Maquininha",
        rules: options.rules ?? [rule()],
      }}
      editingName={options.editingName ?? null}
      errors={options.errors ?? {}}
      feedback={options.feedback ?? null}
      finalFocus={keepFocus}
      onAddRule={handlers.onAddRule}
      onCancel={vi.fn()}
      onClosed={vi.fn()}
      onDismiss={handlers.onDismiss}
      online={options.online ?? true}
      onNameChange={handlers.onNameChange}
      onRemoveRule={handlers.onRemoveRule}
      onSubmit={handlers.onSubmit}
      onUpdateRule={handlers.onUpdateRule}
      open
      pending={options.pending ?? false}
    />
  );
  return { ...handlers, dialog: screen.getByRole("dialog") };
}

function feeGroup(dialog: HTMLElement, name: string) {
  return within(dialog).getByRole("group", { name });
}

function fieldNamed(scope: HTMLElement, label: string) {
  return within(scope).getByRole("textbox", {
    name: label,
  }) as HTMLInputElement;
}

function feeModeDescription(scope: HTMLElement, title: string) {
  const mode = within(feeGroup(scope, title)).getByRole("combobox", {
    name: "Tipo de taxa",
  });
  return (mode.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

function pressEscape() {
  fireEvent.keyDown(document.activeElement ?? document.body, {
    code: "Escape",
    key: "Escape",
  });
}

afterEach(cleanup);

describe("PF-1: título e rótulo do botão de enviar", () => {
  it("forma nova: título Nova forma de receber e botão Criar forma de receber", () => {
    const { dialog } = drawForm();
    expect(
      within(dialog).getByRole("heading", { name: "Nova forma de receber" })
    ).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Criar forma de receber" })
    ).toBeTruthy();
  });

  it("editando: título Editar forma de receber e botão Salvar alterações", () => {
    const { dialog } = drawForm({ editingName: "Maquininha" });
    expect(
      within(dialog).getByRole("heading", { name: "Editar forma de receber" })
    ).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Salvar alterações" })
    ).toBeTruthy();
  });

  it("duplicada: Criar mesmo assim, também editando", () => {
    const { dialog } = drawForm({ confirmDuplicate: true });
    expect(
      within(dialog).getByRole("button", { name: "Criar mesmo assim" })
    ).toBeTruthy();
    cleanup();
    const editing = drawForm({
      confirmDuplicate: true,
      editingName: "Maquininha",
    });
    expect(
      within(editing.dialog).getByRole("button", { name: "Criar mesmo assim" })
    ).toBeTruthy();
  });

  it("salvando: Salvando… vence os outros rótulos, com aria-busy, e Cancelar e enviar ficam desligados", () => {
    const { dialog } = drawForm({
      confirmDuplicate: true,
      editingName: "Maquininha",
      pending: true,
    });
    const submit = within(dialog).getByRole("button", { name: "Salvando…" });
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect(
      (
        within(dialog).getByRole("button", {
          name: "Cancelar",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });

  it("fora do envio o botão não declara aria-busy e nada está desligado", () => {
    const { dialog } = drawForm();
    const submit = within(dialog).getByRole("button", {
      name: "Criar forma de receber",
    }) as HTMLButtonElement;
    expect(submit.getAttribute("aria-busy")).toBeNull();
    expect(submit.disabled).toBe(false);
    expect(
      (
        within(dialog).getByRole("button", {
          name: "Cancelar",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false);
  });

  it("o feedback da página aparece no corpo, antes do campo do nome", () => {
    const { dialog } = drawForm({ feedback: "Não foi possível salvar." });
    const feedback = within(dialog).getByText("Não foi possível salvar.");
    const name = within(dialog).getByRole("textbox", {
      name: "Nome da forma de receber",
    });
    const order = [...dialog.querySelectorAll("*")];
    expect(order.indexOf(feedback)).toBeLessThan(order.indexOf(name));
  });
});

describe("PF-2: campos por método", () => {
  it("Pix não tem parcelas nem Quem parcela", () => {
    const { dialog } = drawForm({ rules: [rule({ method: "pix" })] });
    expect(within(dialog).queryByText(INSTALLMENTS_LABEL)).toBeNull();
    expect(within(dialog).queryByText("Quem parcela")).toBeNull();
  });

  it("cartão de crédito tem os dois", () => {
    const { dialog } = drawForm({ rules: [rule({ method: "credit_card" })] });
    expect(fieldNamed(dialog, INSTALLMENTS_LABEL)).toBeTruthy();
    expect(
      within(dialog).getByRole("combobox", { name: "Quem parcela" })
    ).toBeTruthy();
  });

  it("o prazo de recebimento vale para todo método, com dica, teclado numérico, limite e exemplo", () => {
    for (const method of ["pix", "credit_card"] as const) {
      const { dialog } = drawForm({ rules: [rule({ method })] });
      const settlement = fieldNamed(dialog, SETTLEMENT_LABEL);
      expect(within(dialog).getByText(SETTLEMENT_HINT)).toBeTruthy();
      expect(settlement.getAttribute("inputmode")).toBe("numeric");
      expect(settlement.maxLength).toBe(
        String(MAX_EXPECTED_SETTLEMENT_DAYS).length
      );
      expect(settlement.placeholder).toBe("Não informado");
      cleanup();
    }
  });
});

describe("PF-3: o que cada campo manda", () => {
  it("digitar no nome chama onNameChange", () => {
    const { dialog, onNameChange } = drawForm();
    fireEvent.change(fieldNamed(dialog, "Nome da forma de receber"), {
      target: { value: "Pix da loja" },
    });
    expect(onNameChange).toHaveBeenCalledWith("Pix da loja");
  });

  it("o prazo manda expectedSettlementDays e as parcelas mandam installments", () => {
    const current = rule({ method: "credit_card" });
    const { dialog, onUpdateRule } = drawForm({ rules: [current] });
    fireEvent.change(fieldNamed(dialog, SETTLEMENT_LABEL), {
      target: { value: "30" },
    });
    expect(onUpdateRule).toHaveBeenLastCalledWith(current.draftId, {
      expectedSettlementDays: "30",
    });
    fireEvent.change(fieldNamed(dialog, INSTALLMENTS_LABEL), {
      target: { value: "6" },
    });
    expect(onUpdateRule).toHaveBeenLastCalledWith(current.draftId, {
      installments: "6",
    });
  });

  it("escolher o método manda method e escolher quem parcela manda installmentPlan", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    const current = rule({ method: "credit_card" });
    const { dialog, onUpdateRule } = drawForm({ rules: [current] });
    await user.click(within(dialog).getByRole("combobox", { name: "Método" }));
    await user.click(
      await screen.findByRole("option", { name: "Dinheiro" }, SLOW_FIND)
    );
    expect(onUpdateRule).toHaveBeenLastCalledWith(current.draftId, {
      method: "cash",
    });
    await user.click(
      within(dialog).getByRole("combobox", { name: "Quem parcela" })
    );
    await user.click(
      await screen.findByRole("option", { name: "Emissor (banco)" }, SLOW_FIND)
    );
    expect(onUpdateRule).toHaveBeenLastCalledWith(current.draftId, {
      installmentPlan: "issuer",
    });
  });
});

describe("PF-4: campos da taxa", () => {
  it("Desconhecida (padrão) nas duas taxas: uma dica só, sob processamento, sem campo de valor", () => {
    const { dialog } = drawForm();
    expect(within(dialog).getAllByText(UNKNOWN_HINT)).toHaveLength(1);
    expect(feeModeDescription(dialog, PROCESSING)).toContain(UNKNOWN_HINT);
    expect(feeModeDescription(dialog, ANTICIPATION)).not.toContain(
      UNKNOWN_HINT
    );
    expect(within(dialog).queryByText(FIXED_LABEL)).toBeNull();
    expect(within(dialog).queryByText(PERCENTAGE_LABEL)).toBeNull();
  });

  it("Nenhuma: nem dica nem campo", () => {
    const { dialog } = drawForm({
      rules: [
        rule({
          anticipationFee: fee({ mode: "none" }),
          processingFee: fee({ mode: "none" }),
        }),
      ],
    });
    expect(within(dialog).queryByText(UNKNOWN_HINT)).toBeNull();
    expect(within(dialog).queryByText(FIXED_LABEL)).toBeNull();
    expect(within(dialog).queryByText(PERCENTAGE_LABEL)).toBeNull();
  });

  it("só a antecipação em Desconhecida: a dica fica sob ela", () => {
    const { dialog } = drawForm({
      rules: [rule({ processingFee: fee({ mode: "none" }) })],
    });
    expect(within(dialog).getAllByText(UNKNOWN_HINT)).toHaveLength(1);
    expect(feeModeDescription(dialog, ANTICIPATION)).toContain(UNKNOWN_HINT);
  });

  it("duas regras: uma dica em cada", () => {
    const { dialog } = drawForm({ rules: [rule(), rule()] });
    for (const name of ["Regra 1", "Regra 2"]) {
      const group = within(dialog).getByRole("group", { name });
      expect(within(group).getAllByText(UNKNOWN_HINT)).toHaveLength(1);
      expect(feeModeDescription(group, PROCESSING)).toContain(UNKNOWN_HINT);
    }
  });

  it("Valor fixo: só o valor fixo, com R$ e exemplo", () => {
    const { dialog } = drawForm({
      rules: [rule({ processingFee: fee({ mode: "fixed" }) })],
    });
    const group = feeGroup(dialog, PROCESSING);
    const fixed = fieldNamed(group, FIXED_LABEL);
    expect(fixed.placeholder).toBe("Ex.: 0,50");
    expect(fixed.getAttribute("inputmode")).toBe("decimal");
    expect(within(group).getByText("R$")).toBeTruthy();
    expect(within(group).queryByText(PERCENTAGE_LABEL)).toBeNull();
    expect(within(group).queryByText(UNKNOWN_HINT)).toBeNull();
  });

  it("Percentual: só a porcentagem, com % e exemplo", () => {
    const { dialog } = drawForm({
      rules: [rule({ processingFee: fee({ mode: "percentage" }) })],
    });
    const group = feeGroup(dialog, PROCESSING);
    const percentage = fieldNamed(group, PERCENTAGE_LABEL);
    expect(percentage.placeholder).toBe("Ex.: 2,99");
    expect(percentage.getAttribute("inputmode")).toBe("decimal");
    expect(within(group).getByText("%")).toBeTruthy();
    expect(within(group).queryByText(FIXED_LABEL)).toBeNull();
  });

  it("Fixo e percentual: os dois campos", () => {
    const { dialog } = drawForm({
      rules: [rule({ anticipationFee: fee({ mode: "fixed_and_percentage" }) })],
    });
    const group = feeGroup(dialog, ANTICIPATION);
    expect(fieldNamed(group, FIXED_LABEL)).toBeTruthy();
    expect(fieldNamed(group, PERCENTAGE_LABEL)).toBeTruthy();
  });

  it("a porcentagem digitada com vírgula fica com vírgula no campo, na chave da taxa de cada bloco", () => {
    const current = rule({
      anticipationFee: fee({ mode: "percentage" }),
      processingFee: fee({ mode: "percentage" }),
    });
    const { dialog, onUpdateRule } = drawForm({ rules: [current] });
    fireEvent.change(
      fieldNamed(feeGroup(dialog, PROCESSING), PERCENTAGE_LABEL),
      {
        target: { value: "2,5" },
      }
    );
    expect(onUpdateRule).toHaveBeenLastCalledWith(current.draftId, {
      processingFee: { fixedAmount: "", mode: "percentage", percentage: "2,5" },
    });
    fireEvent.change(
      fieldNamed(feeGroup(dialog, ANTICIPATION), PERCENTAGE_LABEL),
      { target: { value: "1,2" } }
    );
    expect(onUpdateRule).toHaveBeenLastCalledWith(current.draftId, {
      anticipationFee: {
        fixedAmount: "",
        mode: "percentage",
        percentage: "1,2",
      },
    });
  });

  it("o valor fixo vai na chave fixedAmount da taxa de processamento, com o resto intacto", () => {
    const current = rule({ processingFee: fee({ mode: "fixed" }) });
    const { dialog, onUpdateRule } = drawForm({ rules: [current] });
    fireEvent.change(fieldNamed(feeGroup(dialog, PROCESSING), FIXED_LABEL), {
      target: { value: "3" },
    });
    expect(onUpdateRule).toHaveBeenLastCalledWith(current.draftId, {
      processingFee: { fixedAmount: "3", mode: "fixed", percentage: "" },
    });
  });

  it("trocar o tipo de taxa mantém o que já estava digitado", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    const current = rule({
      processingFee: fee({
        fixedAmount: "0,50",
        mode: "fixed_and_percentage",
        percentage: "2,5",
      }),
    });
    const { dialog, onUpdateRule } = drawForm({ rules: [current] });
    await user.click(
      within(feeGroup(dialog, PROCESSING)).getByRole("combobox", {
        name: "Tipo de taxa",
      })
    );
    await user.click(
      await screen.findByRole("option", { name: "Nenhuma" }, SLOW_FIND)
    );
    expect(onUpdateRule).toHaveBeenLastCalledWith(current.draftId, {
      processingFee: { fixedAmount: "0,50", mode: "none", percentage: "2,5" },
    });
  });
});

describe("PF-5: erro por campo", () => {
  it("cada campo com erro mostra o texto e aria-invalid", () => {
    const current = rule({
      anticipationFee: fee({ mode: "fixed_and_percentage" }),
      method: "credit_card",
      processingFee: fee({ mode: "fixed_and_percentage" }),
    });
    const errors = {
      [NAME_ID]: "Erro do nome.",
      [ruleFieldId(current, "installments")]: "Erro das parcelas.",
      [ruleFieldId(current, "settlement")]: "Erro do prazo.",
      [`${ruleFieldId(current, "processing")}-fixed`]: "Erro do fixo.",
      [`${ruleFieldId(current, "processing")}-percentage`]:
        "Erro da porcentagem.",
    };
    const { dialog } = drawForm({ errors, rules: [current] });
    const processing = feeGroup(dialog, PROCESSING);
    const anticipation = feeGroup(dialog, ANTICIPATION);
    const expected: [HTMLElement, string, string][] = [
      [dialog, "Nome da forma de receber", "Erro do nome."],
      [dialog, INSTALLMENTS_LABEL, "Erro das parcelas."],
      [dialog, SETTLEMENT_LABEL, "Erro do prazo."],
      [processing, FIXED_LABEL, "Erro do fixo."],
      [processing, PERCENTAGE_LABEL, "Erro da porcentagem."],
    ];
    for (const [scope, label, text] of expected) {
      expect(within(dialog).getByText(text)).toBeTruthy();
      expect(fieldNamed(scope, label).getAttribute("aria-invalid")).toBe(
        "true"
      );
    }
    expect(
      fieldNamed(anticipation, FIXED_LABEL).getAttribute("aria-invalid")
    ).toBeNull();
    expect(
      fieldNamed(anticipation, PERCENTAGE_LABEL).getAttribute("aria-invalid")
    ).toBeNull();
  });

  it("o erro do valor fixo não aparece no campo da porcentagem, nem o contrário", () => {
    const current = rule({
      processingFee: fee({ mode: "fixed_and_percentage" }),
    });
    const { dialog } = drawForm({
      errors: { [`${ruleFieldId(current, "processing")}-fixed`]: "Só o fixo." },
      rules: [current],
    });
    const processing = feeGroup(dialog, PROCESSING);
    expect(
      fieldNamed(processing, FIXED_LABEL).getAttribute("aria-invalid")
    ).toBe("true");
    expect(
      fieldNamed(processing, PERCENTAGE_LABEL).getAttribute("aria-invalid")
    ).toBeNull();
  });

  it("sem erro nenhum, nenhum campo é inválido", () => {
    const { dialog } = drawForm({
      rules: [
        rule({
          method: "credit_card",
          processingFee: fee({ mode: "fixed_and_percentage" }),
        }),
      ],
    });
    expect(dialog.querySelector("[aria-invalid]")).toBeNull();
  });
});

describe("PF-6: remover e adicionar regra", () => {
  it("com uma regra não há Remover regra", () => {
    const { dialog } = drawForm({ rules: [rule()] });
    expect(
      within(dialog).queryByRole("button", { name: REMOVE_RULE })
    ).toBeNull();
  });

  it("com duas regras cada botão remove a regra dele, numerado a partir de 1", () => {
    const first = rule();
    const second = rule();
    const { dialog, onRemoveRule } = drawForm({ rules: [first, second] });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Remover regra 2" })
    );
    expect(onRemoveRule).toHaveBeenLastCalledWith(second.draftId);
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Remover regra 1" })
    );
    expect(onRemoveRule).toHaveBeenLastCalledWith(first.draftId);
    expect(onRemoveRule).toHaveBeenCalledTimes(2);
  });

  it("Adicionar regra chama onAddRule", () => {
    const { dialog, onAddRule } = drawForm();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Adicionar regra" })
    );
    expect(onAddRule).toHaveBeenCalledTimes(1);
  });
});

describe("PF-7: conexão, fechar e enviar", () => {
  it("sem conexão o botão de enviar diz o motivo do aviso do diálogo e não se desliga de verdade", () => {
    const { dialog } = drawForm({ online: false });
    const submit = within(dialog).getByRole("button", {
      name: "Criar forma de receber",
    });
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    expect(submit.getAttribute("aria-describedby")).toBe(REASON_ID);
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    const reason = dialog.querySelector(`#${REASON_ID}`);
    expect(reason?.textContent).toContain("Esta tela precisa de conexão.");
  });

  it("com conexão não há atributo de conexão nem aviso", () => {
    const { dialog } = drawForm({ online: true });
    const submit = within(dialog).getByRole("button", {
      name: "Criar forma de receber",
    });
    expect(submit.getAttribute("aria-disabled")).toBeNull();
    expect(submit.getAttribute("aria-describedby")).toBeNull();
    expect(dialog.querySelector(`#${REASON_ID}`)).toBeNull();
  });

  it("Esc chama onDismiss uma vez", () => {
    const { onDismiss } = drawForm({ pending: false });
    pressEscape();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("Esc durante o envio não fecha", () => {
    const { onDismiss } = drawForm({ pending: true });
    pressEscape();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("enviar o formulário chama onSubmit", () => {
    const { dialog, onSubmit } = drawForm();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Criar forma de receber" })
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
