// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { CATEGORY_REQUIRED_TEXT } from "./expense-model";
import { ExpenseRuleForm } from "./expense-rule-form";
import type { RuleDraft } from "./expense-rule-model";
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
const TODAY = "2026-12-10";
const STARTS_BUTTON = /^Começa em,/;
const ENDS_BUTTON = /^Termina em,/;

const FRETE_ID = "f0000000-0000-4000-8000-000000000031";
const CATEGORIES = [
  {
    archivedAt: null,
    groupKey: "operational",
    id: FRETE_ID,
    name: "Frete",
    status: "active",
    systemKey: null,
  } as ExpenseCategoryReadModel,
];

const SAVED = {
  amount: "1234.50",
  categoryGroup: "operational",
  categoryId: FRETE_ID,
  categoryName: "Frete",
  description: "Sistema",
  endsOn: "2027-06-05",
  frequency: "monthly",
  id: "rule-1",
  nextOccurrenceOn: "2027-01-05",
  payee: "Gráfica Sol",
  startsOn: "2026-12-05",
  status: "active",
  version: 1,
} as unknown as ExpenseRuleReadModel;

const FILLED: RuleDraft = {
  amount: "10,00",
  categoryId: FRETE_ID,
  description: "Aluguel",
  endsOn: "",
  frequency: "monthly",
  payee: "",
  startsOn: TODAY,
};

const noop = () => undefined;
const onSave = vi.fn(() => Promise.resolve(true));

interface Options {
  disabled?: boolean;
  editing?: ExpenseRuleReadModel | null;
  keptDraft?: RuleDraft;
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
      <ExpenseRuleForm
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
const amountInput = () => input("Valor de cada ocorrência");
const categoryBox = () => screen.getByRole("combobox", { name: "Categoria" });
const frequencyBox = () => screen.getByRole("combobox", { name: "Frequência" });
const startsOn = () => screen.getByRole("button", { name: STARTS_BUTTON });
const endsOn = () => screen.getByRole("button", { name: ENDS_BUTTON });
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const CREATE = "Criar despesa recorrente";

beforeEach(() => {
  connection.online = true;
  onSave.mockClear();
});

afterEach(cleanup);

describe("editar uma despesa recorrente", () => {
  it("cada campo abre com o valor gravado e salvar sem mexer o envia igual", async () => {
    renderForm({ editing: SAVED });

    expect(amountInput().value).toBe("1234,50");
    expect(categoryBox().textContent).toContain("Frete");
    expect(input("Descrição").value).toBe("Sistema");
    expect(input("Favorecido").value).toBe("Gráfica Sol");
    expect(endsOn().getAttribute("aria-label")).toBe("Termina em, 05/06/2027");

    await userEvent.setup().click(button("Salvar alterações"));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: "1234.50",
          categoryId: FRETE_ID,
          description: "Sistema",
          endsOn: "2027-06-05",
          frequency: "monthly",
          payee: "Gráfica Sol",
          startsOn: "2026-12-05",
        })
      );
    });
  });

  it("frequência e início aparecem como texto, sem campo para mudar", () => {
    renderForm({ editing: SAVED });

    expect(document.body.textContent).toContain(
      "Todo mês · começa em 05/12/2026"
    );
    expect(screen.queryByRole("combobox", { name: "Frequência" })).toBeNull();
    expect(screen.queryByRole("button", { name: STARTS_BUTTON })).toBeNull();
  });
});

describe("despesa recorrente nova", () => {
  it("o que se digita aparece nos campos", async () => {
    renderForm();
    const user = userEvent.setup();

    await user.type(amountInput(), "12,50");
    await user.type(input("Descrição"), "Envio");

    expect(amountInput().value).toBe("12,50");
    expect(input("Descrição").value).toBe("Envio");
  });

  it("a frequência escolhida é a mostrada e a enviada", async () => {
    renderForm({ keptDraft: FILLED });
    const user = userEvent.setup();

    await user.click(frequencyBox());
    await user.click(
      await screen.findByRole("option", { name: "Toda semana" }, SLOW_FIND)
    );

    await waitFor(() => {
      expect(frequencyBox().textContent).toContain("Toda semana");
    });
    await user.click(button(CREATE));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ frequency: "weekly" })
      );
    });
  });
});

describe("erros do formulário", () => {
  it("com vários campos errados, o foco vai ao primeiro", async () => {
    renderForm();

    await userEvent.setup().click(button(CREATE));

    await waitFor(() => {
      expect(document.activeElement?.id).toBe(amountInput().id);
    });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("o erro de um campo digitado some quando ele muda", async () => {
    renderForm();
    const user = userEvent.setup();
    await user.click(button(CREATE));
    await screen.findByText("Descreva a despesa recorrente.");

    await user.type(input("Descrição"), "x");

    expect(screen.queryByText("Descreva a despesa recorrente.")).toBeNull();
    expect(amountInput().getAttribute("aria-invalid")).toBe("true");
  });

  it("o erro da categoria some quando se escolhe uma", async () => {
    renderForm({ keptDraft: { ...FILLED, categoryId: "" } });
    const user = userEvent.setup();
    await user.click(button(CREATE));
    await screen.findByText(CATEGORY_REQUIRED_TEXT);

    await user.click(categoryBox());
    await user.click(
      await screen.findByRole("option", { name: "Frete" }, SLOW_FIND)
    );

    await waitFor(() => {
      expect(screen.queryByText(CATEGORY_REQUIRED_TEXT)).toBeNull();
    });
  });

  it("o erro do início some quando se escolhe outra data", async () => {
    renderForm({ keptDraft: { ...FILLED, startsOn: "2029-01-01" } });
    const user = userEvent.setup();
    await user.click(button(CREATE));
    await waitFor(() => {
      expect(startsOn().getAttribute("aria-invalid")).toBe("true");
    });

    await user.click(startsOn());
    await user.click(
      await screen.findByRole("button", { name: "Hoje" }, SLOW_FIND)
    );

    await waitFor(() => {
      expect(startsOn().getAttribute("aria-invalid")).toBeNull();
    });
  });

  it("um término antes do início é dito no campo, e some ao limpar a data", async () => {
    renderForm({ keptDraft: { ...FILLED, endsOn: "2026-12-01" } });
    const user = userEvent.setup();

    await user.click(button(CREATE));

    expect(
      await screen.findByText("O término não pode ser antes do início.")
    ).toBeTruthy();
    expect(endsOn().getAttribute("aria-invalid")).toBe("true");
    expect(onSave).not.toHaveBeenCalled();

    await user.click(button("Limpar data de término"));

    expect(
      screen.queryByText("O término não pode ser antes do início.")
    ).toBeNull();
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

    const submit = button(CREATE);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    const reason = submit.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(reason)?.textContent).toContain(
      "precisa de conexão"
    );
  });
});

const noOrigin = () => () => null;

function Reopenable() {
  const form = useFormDialog<ExpenseRuleReadModel, RuleDraft>({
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
        <ExpenseRuleForm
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
