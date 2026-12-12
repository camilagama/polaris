// @vitest-environment happy-dom
import type { CategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/ui/dialog";

const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

import { CategoryForm } from "./category-form";

const REQUIRED = "Informe o nome da categoria.";
const LIMIT = /Limite de 100 caracteres/;
const FIELD = "Nome da categoria";

const camisetas: CategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Camisetas",
  organizationId: "org",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
};

const noop = () => undefined;

function renderForm({
  editing = null,
  onSave = () => Promise.resolve(),
  saving = false,
}: {
  editing?: CategoryReadModel | null;
  onSave?: (name: string) => Promise<void>;
  saving?: boolean;
} = {}) {
  return render(
    <Dialog open>
      <CategoryForm
        disabled={saving}
        editing={editing}
        feedback={null}
        onCancel={noop}
        onDraftChange={noop}
        onSave={onSave}
        saving={saving}
      />
    </Dialog>
  );
}

const submit = (name: string) => screen.getByRole("button", { name });

afterEach(() => {
  cleanup();
  connection.online = true;
});

describe("the title and the button of the category dialog", () => {
  it("creating says 'Nova categoria' with an empty field and 'Adicionar categoria'", () => {
    renderForm();
    expect(
      screen.getByRole("heading", { name: "Nova categoria" })
    ).toBeTruthy();
    expect((screen.getByLabelText(FIELD) as HTMLInputElement).value).toBe("");
    expect(submit("Adicionar categoria")).toBeTruthy();
  });

  it("renaming says 'Renomear categoria' with the current name and 'Salvar alterações'", () => {
    renderForm({ editing: camisetas });
    expect(
      screen.getByRole("heading", { name: "Renomear categoria" })
    ).toBeTruthy();
    expect((screen.getByLabelText(FIELD) as HTMLInputElement).value).toBe(
      "Camisetas"
    );
    expect(screen.getByText("9/100 caracteres")).toBeTruthy();
    expect(submit("Salvar alterações")).toBeTruthy();
  });
});

describe("the category dialog with an empty name", () => {
  it.each([
    ["empty", ""],
    ["only spaces", "   "],
  ])(
    "says the name is required and sends nothing when it is %s",
    async (_label, typed) => {
      const onSave = vi.fn();
      const user = userEvent.setup();
      renderForm({ editing: camisetas, onSave });
      const field = screen.getByLabelText(FIELD);

      await user.clear(field);
      if (typed !== "") {
        await user.type(field, typed);
      }
      await user.click(submit("Salvar alterações"));

      const message = screen.getByText(REQUIRED).closest("[data-slot]");
      expect(message?.getAttribute("data-slot")).toBe("field-error");
      expect(message?.getAttribute("role")).toBe("alert");
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(field.getAttribute("aria-describedby")).toContain(
        message?.id ?? "no-message"
      );
      expect(onSave).not.toHaveBeenCalled();
    }
  );

  it("says it also without a connection, since nothing was typed to keep", async () => {
    connection.online = false;
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderForm({ editing: camisetas, onSave });
    await user.clear(screen.getByLabelText(FIELD));
    await user.click(submit("Salvar alterações"));

    expect(screen.getByText(REQUIRED)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("takes the message away when the person types again", async () => {
    const user = userEvent.setup();
    renderForm({ editing: camisetas });
    const field = screen.getByLabelText(FIELD);
    await user.clear(field);
    await user.click(submit("Salvar alterações"));
    await user.type(field, "Blusas");

    expect(screen.queryByText(REQUIRED)).toBeNull();
    expect(field.getAttribute("aria-invalid")).toBeNull();
  });

  it("does not bring the message back when the person types and erases again before sending", async () => {
    const user = userEvent.setup();
    renderForm({ editing: camisetas });
    const field = screen.getByLabelText(FIELD);
    await user.clear(field);
    await user.click(submit("Salvar alterações"));
    expect(screen.getByText(REQUIRED)).toBeTruthy();

    await user.type(field, "B");
    await user.keyboard("{Backspace}");

    expect((field as HTMLInputElement).value).toBe("");
    expect(screen.queryByText(REQUIRED)).toBeNull();
    expect(field.getAttribute("aria-invalid")).toBeNull();

    await user.click(submit("Salvar alterações"));
    expect(screen.getByText(REQUIRED)).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
  });
});

describe("the category dialog with a name over the limit", () => {
  it("says the limit, not the required message, and turns the button off", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderForm({ editing: camisetas, onSave });
    const field = screen.getByLabelText(FIELD);
    await user.clear(field);
    await user.click(field);
    await user.paste("a".repeat(101));

    expect(screen.queryByText(REQUIRED)).toBeNull();
    expect(screen.getByText(LIMIT)).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    const button = submit("Salvar alterações") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await user.click(button);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("the category dialog without a connection", () => {
  it("keeps the button on and reachable, with the reason, and says it above the buttons", () => {
    connection.online = false;
    renderForm({ editing: camisetas });
    const button = submit("Salvar alterações");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect((button as HTMLButtonElement).disabled).toBe(false);
    const reason = button.getAttribute("aria-describedby");
    expect(reason).toBeTruthy();
    expect(document.getElementById(reason ?? "")).toBeTruthy();
  });

  it("draws no reason with a connection", () => {
    renderForm({ editing: camisetas });
    expect(
      submit("Salvar alterações").getAttribute("aria-disabled")
    ).toBeNull();
  });
});

describe("a valid name", () => {
  it("is sent as typed", async () => {
    const onSave = vi.fn(() => Promise.resolve());
    const user = userEvent.setup();
    renderForm({ editing: camisetas, onSave });
    const field = screen.getByLabelText(FIELD);
    await user.clear(field);
    await user.type(field, "Blusas");
    await user.click(submit("Salvar alterações"));

    expect(onSave).toHaveBeenCalledExactlyOnceWith("Blusas");
    expect(screen.queryByText(REQUIRED)).toBeNull();
  });
});

describe("the submit button while the command runs", () => {
  it.each([
    ["a new category", null],
    ["a rename", camisetas],
  ])(
    "says Salvando… and takes no second send for %s",
    async (_name, editing) => {
      const onSave = vi.fn(() => Promise.resolve());
      const user = userEvent.setup();
      renderForm({ editing, onSave, saving: true });
      const button = submit("Salvando…") as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      await user.click(button);
      expect(onSave).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("button", { name: "Adicionar categoria" })
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Salvar alterações" })
      ).toBeNull();
    }
  );

  it("keeps the resting label when only the name is too long", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText(FIELD), "a".repeat(101));
    const button = submit("Adicionar categoria") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Salvando…" })).toBeNull();
  });

  it("keeps the resting label without a connection", () => {
    connection.online = false;
    renderForm({ editing: camisetas });
    expect(submit("Salvar alterações").getAttribute("aria-disabled")).toBe(
      "true"
    );
  });
});
