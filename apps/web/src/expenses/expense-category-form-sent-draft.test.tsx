// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/ui/dialog";
import { ExpenseCategoryForm } from "./expense-category-form";

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

const LONG_JOURNEY = 20_000;
const SLOW_FIND = { timeout: 10_000 };
const NAME_FIELD = "Nome da categoria";

const freight = {
  groupKey: "operational",
  name: "Frete",
} as ExpenseCategoryReadModel;

/** The callbacks stay the same through the whole life of the form, as in the panel. */
function mount(editing: ExpenseCategoryReadModel | null) {
  const onCancel = vi.fn();
  const onDraftChange = vi.fn();
  const onSave = vi.fn(() => Promise.resolve());
  render(
    <Dialog open>
      <ExpenseCategoryForm
        editing={editing}
        feedback={null}
        onCancel={onCancel}
        onDraftChange={onDraftChange}
        onSave={onSave}
        saving={false}
      />
    </Dialog>
  );
  return { onCancel, onSave };
}

afterEach(cleanup);

describe("ExpenseCategoryForm: o que vai no envio", () => {
  it("o grupo escolhido depois de digitar o nome vai junto", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    const { onSave } = mount(null);

    await user.type(screen.getByLabelText(NAME_FIELD), "Tarifa bancária");
    await user.click(screen.getByRole("combobox", { name: "Grupo" }));
    await user.click(
      await screen.findByRole("option", { name: "Financeira" }, SLOW_FIND)
    );
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", { name: "Grupo" }).textContent
      ).toContain("Financeira")
    );
    await user.click(
      screen.getByRole("button", { name: "Adicionar categoria" })
    );

    expect(onSave).toHaveBeenCalledWith({
      group: "financial",
      name: "Tarifa bancária",
    });
  });

  it("renomear só trocando maiúscula por minúscula salva o nome novo", async () => {
    const user = userEvent.setup();
    const { onCancel, onSave } = mount(freight);
    const name = screen.getByLabelText(NAME_FIELD);

    await user.clear(name);
    await user.type(name, "frete");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(onSave).toHaveBeenCalledWith({
      group: "operational",
      name: "frete",
    });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("o nome para nos 100 caracteres que o servidor aceita", async () => {
    const user = userEvent.setup();
    const { onSave } = mount(null);
    const name = screen.getByLabelText<HTMLInputElement>(NAME_FIELD);

    await user.click(name);
    await user.paste("a".repeat(101));
    await user.click(
      screen.getByRole("button", { name: "Adicionar categoria" })
    );

    expect(name.value).toBe("a".repeat(100));
    expect(onSave).toHaveBeenCalledWith({
      group: "operational",
      name: "a".repeat(100),
    });
  });
});
