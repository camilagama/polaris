// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/ui/dialog";
import {
  type CategoryDraft,
  ExpenseCategoryForm,
} from "./expense-category-form";

const connection = { online: true };

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

const LONG_JOURNEY = 20_000;
const SLOW_FIND = { timeout: 10_000 };
const NAME_FIELD = "Nome da categoria";
const NAME_REQUIRED = "Informe o nome da categoria.";
const NOTICE_TEXT = /Esta tela precisa de conexão/;
const GROUP_OPTIONS = [
  "Comercial",
  "Operacional/Administrativa",
  "Financeira",
  "Impostos",
  "Outras",
];

const freight = {
  groupKey: "operational",
  name: "Frete",
} as ExpenseCategoryReadModel;

interface Mounted {
  onCancel: ReturnType<typeof vi.fn>;
  onDraftChange: ReturnType<typeof vi.fn>;
  onSave: ReturnType<typeof vi.fn>;
}

interface Options {
  editing?: ExpenseCategoryReadModel | null;
  feedback?: { kind: "error" | "success"; text: string } | null;
  keptDraft?: CategoryDraft;
  saving?: boolean;
}

function mount(options: Options = {}): Mounted {
  const onCancel = vi.fn();
  const onDraftChange = vi.fn();
  const onSave = vi.fn(() => Promise.resolve());
  render(
    <Dialog open>
      <ExpenseCategoryForm
        editing={options.editing ?? null}
        feedback={options.feedback ?? null}
        keptDraft={options.keptDraft}
        onCancel={onCancel}
        onDraftChange={onDraftChange}
        onSave={onSave}
        saving={options.saving ?? false}
      />
    </Dialog>
  );
  return { onCancel, onDraftChange, onSave };
}

const nameField = () => screen.getByLabelText(NAME_FIELD) as HTMLInputElement;
const groupField = () => screen.getByRole("combobox", { name: "Grupo" });
const submitButton = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  connection.online = true;
});

afterEach(cleanup);

describe("ExpenseCategoryForm: nova e renomear", () => {
  it("nova mostra o grupo padrão e o nome vazio; renomear esconde o grupo e traz o nome", () => {
    mount();
    expect(screen.getByText("Nova categoria")).toBeTruthy();
    expect(groupField().textContent).toContain("Operacional/Administrativa");
    expect(nameField().value).toBe("");
    expect(submitButton("Adicionar categoria")).toBeTruthy();
    cleanup();

    mount({ editing: freight });
    expect(screen.getByText("Renomear categoria")).toBeTruthy();
    expect(screen.queryByText("Grupo")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(nameField().value).toBe("Frete");
    expect(submitButton("Salvar alterações")).toBeTruthy();
  });
});

describe("ExpenseCategoryForm: nome em branco", () => {
  it("vazio e só com espaços avisam, levam o foco ao campo e não enviam; digitar tira o aviso", async () => {
    const user = userEvent.setup();
    const { onCancel, onSave } = mount();

    await user.click(submitButton("Adicionar categoria"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(NAME_REQUIRED);
    expect(nameField().getAttribute("aria-invalid")).toBe("true");
    const describedBy = nameField().getAttribute("aria-describedby") ?? "";
    expect(describedBy.split(" ")).toContain(alert.id);
    await waitFor(() => expect(document.activeElement).toBe(nameField()));

    await user.click(nameField());
    await user.type(nameField(), "   ");
    expect(screen.queryByRole("alert")).toBeNull();
    (document.activeElement as HTMLElement).blur();

    await user.click(submitButton("Adicionar categoria"));
    expect((await screen.findByRole("alert")).textContent).toBe(NAME_REQUIRED);
    await waitFor(() => expect(document.activeElement).toBe(nameField()));
    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();

    await user.type(nameField(), "a");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(nameField().getAttribute("aria-invalid")).toBeNull();
  });
});

describe("ExpenseCategoryForm: renomear com o mesmo nome", () => {
  it("o nome igual, também com espaços em volta, só fecha; o nome novo envia uma vez com o grupo da categoria", async () => {
    const user = userEvent.setup();
    const { onCancel, onSave } = mount({ editing: freight });

    await user.click(submitButton("Salvar alterações"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();

    await user.clear(nameField());
    await user.type(nameField(), "  Frete ");
    await user.click(submitButton("Salvar alterações"));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onSave).not.toHaveBeenCalled();

    await user.clear(nameField());
    await user.type(nameField(), "Transporte");
    await user.click(submitButton("Salvar alterações"));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      group: "operational",
      name: "Transporte",
    });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});

describe("ExpenseCategoryForm: grupo da categoria nova", () => {
  it("lista os 5 grupos na ordem fixa e envia o grupo escolhido com o nome", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    const { onDraftChange, onSave } = mount();

    await user.click(groupField());
    const options = await screen.findAllByRole("option", {}, SLOW_FIND);
    expect(options.map((option) => option.textContent)).toEqual(GROUP_OPTIONS);
    await user.click(screen.getByRole("option", { name: "Financeira" }));
    await waitFor(() =>
      expect(groupField().textContent).toContain("Financeira")
    );

    expect(onDraftChange).toHaveBeenLastCalledWith({
      group: "financial",
      name: "",
    });

    await user.type(nameField(), "Tarifa bancária");
    await user.click(submitButton("Adicionar categoria"));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      group: "financial",
      name: "Tarifa bancária",
    });
  });
});

describe("ExpenseCategoryForm: rascunho", () => {
  it("sobe null enquanto igual ao inicial e o que foi digitado quando muda", async () => {
    const user = userEvent.setup();
    const { onDraftChange } = mount();
    expect(onDraftChange).toHaveBeenLastCalledWith(null);

    await user.type(nameField(), "A");
    expect(onDraftChange).toHaveBeenLastCalledWith({
      group: "operational",
      name: "A",
    });

    await user.clear(nameField());
    expect(onDraftChange).toHaveBeenLastCalledWith(null);
  });

  it("o rascunho guardado reabre com nome e grupo e é reportado; em renomear, igual ao inicial reporta null", () => {
    const kept: CategoryDraft = { group: "taxes", name: "Rascunho" };
    const created = mount({ keptDraft: kept });
    expect(nameField().value).toBe("Rascunho");
    expect(groupField().textContent).toContain("Impostos");
    expect(created.onDraftChange).toHaveBeenLastCalledWith(kept);
    cleanup();

    const renamed = mount({
      editing: freight,
      keptDraft: { group: "operational", name: "Frete" },
    });
    expect(nameField().value).toBe("Frete");
    expect(renamed.onDraftChange).toHaveBeenLastCalledWith(null);
  });
});

describe("ExpenseCategoryForm: retorno do comando e desabilitado", () => {
  it("o retorno do comando aparece no corpo como alerta", () => {
    mount({
      feedback: { kind: "error", text: "Não foi possível salvar." },
    });
    expect(screen.getByRole("alert").textContent).toBe(
      "Não foi possível salvar."
    );
  });

  it("salvando desliga o grupo, o nome, Cancelar e o botão de enviar, que diz Salvando…", () => {
    mount({ saving: true });
    expect(groupField().hasAttribute("disabled")).toBe(true);
    expect(nameField().disabled).toBe(true);
    expect((submitButton("Cancelar") as HTMLButtonElement).disabled).toBe(true);
    expect((submitButton("Salvando…") as HTMLButtonElement).disabled).toBe(
      true
    );
    expect(
      screen.queryByRole("button", { name: "Adicionar categoria" })
    ).toBeNull();
  });

  it("habilitado não desliga nenhum deles", () => {
    mount();
    expect(groupField().hasAttribute("disabled")).toBe(false);
    expect(nameField().disabled).toBe(false);
    expect((submitButton("Cancelar") as HTMLButtonElement).disabled).toBe(
      false
    );
    expect(
      (submitButton("Adicionar categoria") as HTMLButtonElement).disabled
    ).toBe(false);
  });
});

describe("ExpenseCategoryForm: sem conexão", () => {
  it("mostra o aviso e marca o botão de enviar apontando para ele; com conexão, nenhum dos dois", () => {
    connection.online = false;
    mount();
    const notice = screen.getByText(NOTICE_TEXT);
    const button = submitButton("Adicionar categoria");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe(notice.id);
    cleanup();

    connection.online = true;
    mount();
    expect(screen.queryByText(NOTICE_TEXT)).toBeNull();
    const online = submitButton("Adicionar categoria");
    expect(online.getAttribute("aria-disabled")).toBeNull();
    expect(online.getAttribute("aria-describedby")).toBeNull();
  });
});
