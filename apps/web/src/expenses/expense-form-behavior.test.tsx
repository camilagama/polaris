// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
} from "@polaris/contracts";
import { MAX_EXPENSE_DESCRIPTION_LENGTH } from "@polaris/domain/expenses/expense";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { ExpenseForm } from "./expense-form";
import { CATEGORY_REQUIRED_TEXT, type ExpenseDraft } from "./expense-model";
import { FormDialogFrame } from "./form-dialog-frame";
import { useFormDialog } from "./use-form-dialog";

const connection = { online: true };

vi.setConfig({ testTimeout: 20_000 });

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

const SLOW_FIND = { timeout: 10_000 };
const TODAY = "2026-11-27";
const COMPETENCE_BUTTON = /^Data de competência,/;

function makeCategory(
  id: string,
  name: string,
  status: "active" | "archived" = "active"
): ExpenseCategoryReadModel {
  return {
    archivedAt: status === "archived" ? "2026-11-01T00:00:00.000Z" : null,
    groupKey: "operational",
    id,
    name,
    status,
    systemKey: null,
  } as ExpenseCategoryReadModel;
}

const FRETE_ID = "f0000000-0000-4000-8000-000000000021";
const OLD_ID = "f0000000-0000-4000-8000-000000000022";
const CATEGORIES = [
  makeCategory(FRETE_ID, "Frete"),
  makeCategory(OLD_ID, "Embalagem", "archived"),
];

const SAVED = {
  amount: "1234.50",
  categoryId: OLD_ID,
  competenceOn: "2026-10-15",
  description: "Caixas",
  id: "e0000002-0000-4000-8000-000000000000",
  payee: "Gráfica Sol",
} as ExpenseReadModel;

const FILLED: ExpenseDraft = {
  amount: "10,00",
  categoryId: FRETE_ID,
  competenceOn: TODAY,
  description: "Aluguel",
  payee: "",
};

const noop = () => undefined;
const onSave = vi.fn(() => Promise.resolve(true));

interface Options {
  disabled?: boolean;
  editing?: ExpenseReadModel | null;
  keptDraft?: ExpenseDraft;
  saving?: boolean;
}

function renderForm({
  disabled = false,
  editing = null,
  keptDraft,
  saving = false,
}: Options = {}) {
  render(
    <Dialog open>
      <ExpenseForm
        categories={CATEGORIES}
        disabled={disabled}
        editing={editing}
        feedback={null}
        keptDraft={keptDraft}
        onCancel={noop}
        onDraftChange={noop}
        onSave={onSave}
        saving={saving}
        today={TODAY}
      />
    </Dialog>
  );
}

const input = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(label, { exact: false });
const amountInput = () => screen.getByLabelText<HTMLInputElement>("Valor");
const categoryBox = () => screen.getByRole("combobox", { name: "Categoria" });
const competence = () =>
  screen.getByRole("button", { name: COMPETENCE_BUTTON });
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

function dayButton(iso: string): Element | null {
  return document.querySelector(`[data-day="${iso}"] button`);
}

beforeEach(() => {
  connection.online = true;
  onSave.mockClear();
});

afterEach(cleanup);

describe("editar uma despesa mostra e envia o que está gravado", () => {
  it("cada campo abre com o valor gravado e salvar sem mexer o envia igual", async () => {
    renderForm({ editing: SAVED });

    expect(amountInput().value).toBe("1234,50");
    expect(competence().getAttribute("aria-label")).toBe(
      "Data de competência, 15/10/2026"
    );
    expect(input("Favorecido").value).toBe("Gráfica Sol");

    await userEvent.setup().click(button("Salvar alterações"));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        amount: "1234.50",
        categoryId: OLD_ID,
        competenceOn: "2026-10-15",
        description: "Caixas",
        payee: "Gráfica Sol",
      });
    });
  });

  it("a categoria arquivada da despesa continua escolhida, com o aviso", () => {
    renderForm({ editing: SAVED });

    expect(categoryBox().textContent).toContain("Embalagem (arquivada)");
  });
});

describe("despesa nova", () => {
  it("começa com a competência em hoje", () => {
    renderForm();

    expect(competence().getAttribute("aria-label")).toBe(
      "Data de competência, 27/11/2026"
    );
  });

  it("o campo do valor pede o teclado numérico", () => {
    renderForm();

    expect(amountInput().getAttribute("inputmode")).toBe("decimal");
  });

  it("o que se digita aparece nos campos", async () => {
    renderForm();
    const user = userEvent.setup();

    await user.type(amountInput(), "12,50");
    await user.type(input("Favorecido"), "Correios");
    await user.type(input("Descrição"), "Envio");

    expect(amountInput().value).toBe("12,50");
    expect(input("Favorecido").value).toBe("Correios");
    expect(input("Descrição").value).toBe("Envio");
  });

  it("a descrição para no limite de caracteres", async () => {
    renderForm();
    const user = userEvent.setup();

    await user.click(input("Descrição"));
    await user.paste("a".repeat(MAX_EXPENSE_DESCRIPTION_LENGTH + 20));

    expect(input("Descrição").value).toHaveLength(
      MAX_EXPENSE_DESCRIPTION_LENGTH
    );
  });

  it("o calendário não deixa escolher antes de 2000", async () => {
    renderForm({ keptDraft: { ...FILLED, competenceOn: "2000-01-01" } });

    await userEvent.setup().click(competence());
    await waitFor(
      () => expect(dayButton("1999-12-31")).not.toBeNull(),
      SLOW_FIND
    );

    expect(dayButton("1999-12-31")?.getAttribute("aria-disabled")).toBe("true");
    expect(dayButton("2000-01-01")?.getAttribute("aria-disabled")).toBeNull();
  });
});

describe("erros do formulário", () => {
  it("sem descrição, o campo diz o que falta e nada é enviado", async () => {
    renderForm({ keptDraft: { ...FILLED, description: "" } });

    await userEvent.setup().click(button("Registrar despesa"));

    expect(await screen.findByText("Descreva a despesa.")).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("com vários campos errados, o foco vai ao primeiro", async () => {
    renderForm();

    await userEvent.setup().click(button("Registrar despesa"));

    await waitFor(() => {
      expect(document.activeElement?.id).toBe(amountInput().id);
    });
  });

  it("o erro de um campo digitado some quando ele muda, e os outros ficam", async () => {
    renderForm();
    const user = userEvent.setup();
    await user.click(button("Registrar despesa"));
    await screen.findByText("Descreva a despesa.");

    await user.type(input("Descrição"), "x");

    expect(screen.queryByText("Descreva a despesa.")).toBeNull();
    expect(input("Descrição").getAttribute("aria-invalid")).toBeNull();
    expect(amountInput().getAttribute("aria-invalid")).toBe("true");
  });

  it("o erro da categoria some quando se escolhe uma", async () => {
    renderForm({ keptDraft: { ...FILLED, categoryId: "" } });
    const user = userEvent.setup();
    await user.click(button("Registrar despesa"));
    await screen.findByText(CATEGORY_REQUIRED_TEXT);
    expect(categoryBox().getAttribute("aria-invalid")).toBe("true");

    await user.click(categoryBox());
    await user.click(
      await screen.findByRole("option", { name: "Frete" }, SLOW_FIND)
    );

    await waitFor(() => {
      expect(screen.queryByText(CATEGORY_REQUIRED_TEXT)).toBeNull();
    });
    expect(categoryBox().getAttribute("aria-invalid")).toBeNull();
  });

  it("o erro da competência some quando se escolhe outra data", async () => {
    renderForm({ keptDraft: { ...FILLED, competenceOn: "2028-06-15" } });
    const user = userEvent.setup();
    await user.click(button("Registrar despesa"));
    await waitFor(() => {
      expect(competence().getAttribute("aria-invalid")).toBe("true");
    });

    await user.click(competence());
    await user.click(
      await screen.findByRole("button", { name: "Hoje" }, SLOW_FIND)
    );

    await waitFor(() => {
      expect(competence().getAttribute("aria-invalid")).toBeNull();
    });
  });
});

describe("os botões do formulário", () => {
  it("enquanto um comando roda, Cancelar e o envio ficam desligados", () => {
    renderForm({ disabled: true, keptDraft: FILLED, saving: true });

    expect(button("Cancelar").disabled).toBe(true);
    expect(button("Salvando…").disabled).toBe(true);
  });

  it("sem conexão, o envio diz que está desligado e por quê", () => {
    connection.online = false;
    renderForm({ keptDraft: FILLED });

    const submit = button("Registrar despesa");
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    const reason = submit.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(reason)?.textContent).toContain(
      "precisa de conexão"
    );
  });
});

const noOrigin = () => () => null;

function Reopenable() {
  const form = useFormDialog<ExpenseReadModel, ExpenseDraft>({
    busy: false,
    onOpen: noop,
    originOf: noOrigin,
  });
  const { openForm } = form;
  const open = useCallback(() => openForm("new"), [openForm]);
  return (
    <>
      <Button onClick={open} type="button">
        abrir
      </Button>
      <FormDialogFrame form={form}>
        <ExpenseForm
          categories={CATEGORIES}
          disabled={false}
          editing={form.editing}
          feedback={null}
          keptDraft={form.keptDraft}
          key={form.formKey}
          onCancel={form.close}
          onDraftChange={form.onDraftChange}
          onSave={onSave}
          saving={false}
          today={TODAY}
        />
      </FormDialogFrame>
    </>
  );
}

describe("fechar com Esc não perde o que foi digitado", () => {
  it("ao abrir de novo, o texto está lá", async () => {
    render(<Reopenable />);
    const user = userEvent.setup();
    await user.click(button("abrir"));
    await user.type(await screen.findByLabelText("Descrição"), "Metade");

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await user.click(button("abrir"));

    await screen.findByRole("dialog");
    expect(input("Descrição").value).toBe("Metade");
  });
});
