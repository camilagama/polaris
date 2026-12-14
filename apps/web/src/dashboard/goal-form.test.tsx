// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { MAX_GOAL_NAME_LENGTH } from "@polaris/domain/goals/goal";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "../lib/unsent-work";
import { GoalCreateForm, GoalEditForm } from "./goal-form";
import {
  type GoalDraft,
  goalTargetInputText,
  newGoalDraft,
  validateGoalDraft,
  validateGoalEdit,
} from "./goal-model";

const TODAY = "2026-12-01";
const MONTH = "2026-12";
const NAME_FIELD = { name: /^Nome/ };
const TARGET_FIELD = { name: /^Valor da meta/ };
const LONG_JOURNEY = 20_000;
const SLOW_FIND = { timeout: 10_000 };
const PERIOD_BUTTON = /^Período da meta/;
const PERIOD_BUTTON_MONTH = /^Período da meta, 01\/12/;
const KIND_FIELD = /O que medir/;
const EDIT_FORM = { name: /^Editar/ };

function keepFocus(): boolean {
  return true;
}

const onCancel = vi.fn();
const onDismiss = vi.fn();
const onDraftChange = vi.fn();
const onSave = vi.fn();

type CreateProps = Partial<Parameters<typeof GoalCreateForm>[0]>;

function renderCreate(props: CreateProps = {}) {
  return render(
    <GoalCreateForm
      disabled={false}
      feedback={null}
      finalFocus={keepFocus}
      month={MONTH}
      onCancel={onCancel}
      onDismiss={onDismiss}
      onDraftChange={onDraftChange}
      onSave={onSave}
      open
      saving={false}
      today={TODAY}
      {...props}
    />
  );
}

function lastDraftReported(): GoalDraft | null {
  return onDraftChange.mock.lastCall?.[0] ?? null;
}

function typeInto(name: RegExp, value: string) {
  fireEvent.change(screen.getByRole("textbox", { name }), {
    target: { value },
  });
}

function submitCreate() {
  const form = screen.getByRole("dialog").querySelector("form");
  if (!form) {
    throw new Error("o diálogo não tem formulário");
  }
  fireEvent.submit(form);
}

function mustHave(message: string | undefined): string {
  if (message === undefined) {
    throw new Error("o modelo não devolveu o erro esperado");
  }
  return message;
}

function focusedId(): string | undefined {
  return document.activeElement?.id;
}

const GOAL = {
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: "Meta de novembro",
  target: "5000.00",
} as unknown as GoalReadModel;

const COUNT_GOAL = {
  ...GOAL,
  kind: "sale_count",
  target: "50",
} as unknown as GoalReadModel;

type EditProps = Partial<Parameters<typeof GoalEditForm>[0]>;

function renderEdit(props: EditProps = {}) {
  return render(
    <GoalEditForm
      disabled={false}
      goal={GOAL}
      onCancel={onCancel}
      onSave={onSave}
      saving={false}
      {...props}
    />
  );
}

afterEach(() => {
  cleanup();
  for (const mock of [onCancel, onDismiss, onDraftChange, onSave]) {
    mock.mockReset();
  }
});

describe("GoalCreateForm: o rascunho", () => {
  it("o rascunho só vale se mudou: sem digitar, onDraftChange recebe null e nada fica por enviar", () => {
    renderCreate();
    expect(onDraftChange).toHaveBeenLastCalledWith(null);
    expect(hasUnsentWork()).toBe(false);

    typeInto(NAME_FIELD.name, "Meta de dezembro");
    expect(lastDraftReported()).toMatchObject({ name: "Meta de dezembro" });
    expect(hasUnsentWork()).toBe(true);

    typeInto(NAME_FIELD.name, "");
    expect(onDraftChange).toHaveBeenLastCalledWith(null);
    expect(hasUnsentWork()).toBe(false);
  });

  it("o rascunho guardado volta ao abrir; sem ele, o formulário parte do mês na tela", () => {
    const kept: GoalDraft = { ...newGoalDraft(MONTH), name: "Guardada" };
    const first = renderCreate({ keptDraft: kept });
    expect(
      (screen.getByRole("textbox", NAME_FIELD) as HTMLInputElement).value
    ).toBe("Guardada");
    expect(lastDraftReported()).toMatchObject({ name: "Guardada" });
    first.unmount();

    renderCreate();
    expect(
      (screen.getByRole("textbox", NAME_FIELD) as HTMLInputElement).value
    ).toBe("");
    const start = newGoalDraft(MONTH);
    expect(start.startsOn).toBe("2026-12-01");
    expect(start.endsOn).toBe("2026-12-31");
    expect(
      screen.getByRole("button", { name: PERIOD_BUTTON_MONTH })
    ).toBeTruthy();
  });
});

describe("GoalCreateForm: Esc, Cancelar e salvar", () => {
  it("Esc fecha uma vez como dispensa e não como Cancelar; Cancelar chama onCancel", async () => {
    const user = userEvent.setup();
    renderCreate();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1));
    expect(onCancel).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("com o salvamento a caminho o painel desliga o formulário: Esc e Cancelar não fecham nada", async () => {
    const user = userEvent.setup();
    renderCreate({ disabled: true, saving: true });
    const creating = screen.getByRole("button", {
      name: "Salvando…",
    }) as HTMLButtonElement;
    const cancel = screen.getByRole("button", {
      name: "Cancelar",
    }) as HTMLButtonElement;
    expect(creating.disabled).toBe(true);
    expect(cancel.disabled).toBe(true);
    await user.keyboard("{Escape}");
    await user.click(cancel);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("com o formulário desligado, os botões e os campos ficam desligados", () => {
    renderCreate({ disabled: true });
    expect(
      (screen.getByRole("button", { name: "Cancelar" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Criar meta" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (screen.getByRole("textbox", NAME_FIELD) as HTMLInputElement).disabled
    ).toBe(true);
    expect(
      (screen.getByRole("textbox", TARGET_FIELD) as HTMLInputElement).disabled
    ).toBe(true);
  });
});

describe("GoalCreateForm: o envio inválido", () => {
  it("o envio inválido leva o foco ao primeiro campo com erro e digitar no alvo limpa só o erro do alvo", async () => {
    renderCreate();
    typeInto(NAME_FIELD.name, "x".repeat(MAX_GOAL_NAME_LENGTH + 1));
    const expected = validateGoalDraft(
      {
        ...newGoalDraft(MONTH),
        name: "x".repeat(MAX_GOAL_NAME_LENGTH + 1),
      },
      TODAY
    ).errors;
    submitCreate();

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(mustHave(expected.name))).toBeTruthy();
    expect(screen.getByText(mustHave(expected.target))).toBeTruthy();
    await waitFor(() => expect(focusedId()).toBe("goal-create-name"));

    typeInto(TARGET_FIELD.name, "1");
    expect(screen.queryByText(mustHave(expected.target))).toBeNull();
    expect(screen.getByText(mustHave(expected.name))).toBeTruthy();
  });

  it("com o alvo vazio o erro do alvo aparece e o foco vai ao alvo", async () => {
    renderCreate();
    submitCreate();
    const expected = validateGoalDraft(newGoalDraft(MONTH), TODAY).errors;

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(mustHave(expected.target))).toBeTruthy();
    await waitFor(() => expect(focusedId()).toBe("goal-create-target"));

    typeInto(TARGET_FIELD.name, "5");
    expect(screen.queryByText(mustHave(expected.target))).toBeNull();
  });

  it("os dois fins do período são um controle só: o erro do período foca o período", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    renderCreate();
    typeInto(TARGET_FIELD.name, "5000,00");
    await user.click(screen.getByRole("button", { name: PERIOD_BUTTON }));
    await user.click(
      await screen.findByRole("button", { name: "Limpar" }, SLOW_FIND)
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Período da meta, Escolher período",
        })
      ).toBeTruthy()
    );
    (document.activeElement as HTMLElement | null)?.blur();
    submitCreate();

    const expected = validateGoalDraft(
      {
        ...newGoalDraft(MONTH),
        endsOn: "",
        startsOn: "",
        target: "5000,00",
      },
      TODAY
    ).errors;
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(mustHave(expected.startsOn))).toBeTruthy();
    await waitFor(() => expect(focusedId()).toBe("goal-create-period"));
  });
});

describe("GoalCreateForm: o início além de um ano à frente", () => {
  it("mostra o erro no Período, leva o foco a ele e não chama onSave", async () => {
    const kept: GoalDraft = {
      ...newGoalDraft(MONTH),
      endsOn: "2028-01-31",
      startsOn: "2028-01-01",
      target: "5000,00",
    };
    renderCreate({ keptDraft: kept });
    (document.activeElement as HTMLElement | null)?.blur();
    submitCreate();

    expect(onSave).not.toHaveBeenCalled();
    expect(
      screen.getByText("O início pode ser no máximo um ano à frente.")
    ).toBeTruthy();
    await waitFor(() => expect(focusedId()).toBe("goal-create-period"));
  });
});

describe("GoalCreateForm: o erro do fim do período", () => {
  it("só o fim do período com erro também foca o período, o mesmo controle do início", async () => {
    const kept: GoalDraft = {
      ...newGoalDraft(MONTH),
      endsOn: "",
      target: "5000,00",
    };
    const expected = validateGoalDraft(kept, TODAY).errors;
    expect(expected.startsOn).toBeUndefined();
    expect(expected.endsOn).toBeDefined();
    renderCreate({ keptDraft: kept });
    (document.activeElement as HTMLElement | null)?.blur();
    submitCreate();

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(mustHave(expected.endsOn))).toBeTruthy();
    await waitFor(() => expect(focusedId()).toBe("goal-create-period"));
  });
});

describe("GoalCreateForm: o envio válido", () => {
  it("chama onSave uma vez com o que validateGoalDraft devolve", async () => {
    onSave.mockResolvedValue(true);
    renderCreate();
    typeInto(NAME_FIELD.name, "Meta de dezembro");
    typeInto(TARGET_FIELD.name, "5000,00");
    submitCreate();

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const expected = validateGoalDraft(
      {
        ...newGoalDraft(MONTH),
        name: "Meta de dezembro",
        target: "5000,00",
      },
      TODAY
    ).input;
    expect(expected).not.toBeNull();
    expect(onSave).toHaveBeenCalledWith(expected);
  });
});

describe("GoalCreateForm: o alvo por tipo", () => {
  it("em reais o rótulo é Valor da meta, com o R$ e o exemplo; no número de vendas, o rótulo diz o que conta", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    renderCreate();
    const money = screen.getByRole("textbox", TARGET_FIELD) as HTMLInputElement;
    expect(screen.getByText("Valor da meta")).toBeTruthy();
    expect(screen.getByText("R$")).toBeTruthy();
    expect(money.placeholder).toBe("Ex.: 5.000,00");
    expect(money.getAttribute("inputmode")).toBe("decimal");

    await user.click(screen.getByRole("combobox", { name: KIND_FIELD }));
    await user.click(
      await screen.findByRole("option", { name: "Número de vendas" }, SLOW_FIND)
    );

    const count = (await screen.findByRole(
      "textbox",
      { name: "Valor da meta (número de vendas)" },
      SLOW_FIND
    )) as HTMLInputElement;
    expect(count.getAttribute("inputmode")).toBe("numeric");
    expect(count.placeholder).toBe("50");
    expect(screen.queryByText("R$")).toBeNull();
  });
});

describe("GoalEditForm", () => {
  it("abre com o nome e o alvo da meta e só segura a troca de versão se algo mudou", () => {
    renderEdit();
    expect(
      (screen.getByRole("textbox", NAME_FIELD) as HTMLInputElement).value
    ).toBe("Meta de novembro");
    expect(
      (screen.getByRole("textbox", TARGET_FIELD) as HTMLInputElement).value
    ).toBe(goalTargetInputText(GOAL));
    expect(hasUnsentWork()).toBe(false);

    typeInto(NAME_FIELD.name, "Outro nome");
    expect(hasUnsentWork()).toBe(true);

    typeInto(NAME_FIELD.name, "Meta de novembro");
    expect(hasUnsentWork()).toBe(false);
  });

  it("um alvo inválido não salva e leva o foco ao alvo", async () => {
    renderEdit();
    typeInto(TARGET_FIELD.name, "abc");
    fireEvent.submit(screen.getByRole("form", EDIT_FORM));

    expect(onSave).not.toHaveBeenCalled();
    const expected = validateGoalEdit("net_sales", {
      name: "Meta de novembro",
      target: "abc",
    }).errors;
    expect(screen.getByText(mustHave(expected.target))).toBeTruthy();
    await waitFor(() =>
      expect(focusedId()).toBe(`goal-edit-${GOAL.id}-target`)
    );
  });

  it("com erro no nome e no alvo, o foco vai ao nome", async () => {
    renderEdit();
    typeInto(NAME_FIELD.name, "x".repeat(MAX_GOAL_NAME_LENGTH + 1));
    typeInto(TARGET_FIELD.name, "");
    fireEvent.submit(screen.getByRole("form", EDIT_FORM));

    expect(onSave).not.toHaveBeenCalled();
    await waitFor(() => expect(focusedId()).toBe(`goal-edit-${GOAL.id}-name`));
  });

  it("um envio válido chama onSave com o que validateGoalEdit devolve", async () => {
    onSave.mockResolvedValue(true);
    renderEdit();
    typeInto(NAME_FIELD.name, "Meta nova");
    typeInto(TARGET_FIELD.name, "6000,00");
    fireEvent.submit(screen.getByRole("form", EDIT_FORM));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith(
      validateGoalEdit("net_sales", {
        name: "Meta nova",
        target: "6000,00",
      }).input
    );
  });

  it("mostra dentro do formulário o que a falha disse, com o foco nele e o digitado no lugar", async () => {
    renderEdit({
      feedback: { kind: "error", text: "Não deu para salvar. Tente de novo." },
    });
    typeInto(NAME_FIELD.name, "Outro nome");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Não deu para salvar. Tente de novo.");
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(
      (screen.getByRole("textbox", NAME_FIELD) as HTMLInputElement).value
    ).toBe("Outro nome");
  });

  it("diz Salvando… enquanto salva e desliga os campos e os botões", () => {
    renderEdit({ disabled: true, saving: true });
    expect(screen.getByRole("button", { name: "Salvando…" })).toBeTruthy();
    expect(
      (screen.getByRole("textbox", NAME_FIELD) as HTMLInputElement).disabled
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Cancelar edição",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });

  it("Cancelar edição chama onCancel", async () => {
    const user = userEvent.setup();
    renderEdit();
    await user.click(screen.getByRole("button", { name: "Cancelar edição" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("a meta de número de vendas rejeita alvo com vírgula e foca o alvo", async () => {
    renderEdit({ goal: COUNT_GOAL });
    typeInto(TARGET_FIELD.name, "10,5");
    fireEvent.submit(screen.getByRole("form", EDIT_FORM));

    const expected = validateGoalEdit("sale_count", {
      name: "Meta de novembro",
      target: "10,5",
    }).errors;
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(mustHave(expected.target))).toBeTruthy();
    await waitFor(() =>
      expect(focusedId()).toBe(`goal-edit-${GOAL.id}-target`)
    );
  });

  it("a meta de número de vendas parte do alvo inteiro e do rótulo do número", () => {
    renderEdit({ goal: COUNT_GOAL });
    expect(
      (
        screen.getByRole("textbox", {
          name: "Valor da meta (número de vendas)",
        }) as HTMLInputElement
      ).value
    ).toBe("50");
  });
});
