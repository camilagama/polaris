import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Dialog } from "@/ui/dialog";
import { ExpenseCategoryForm } from "./expense-category-form";

const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

const DISABLED_ATTRIBUTE = /\sdisabled(=|\s|>)/;

const noop = () => undefined;
const save = () => Promise.resolve();
const freight = {
  groupKey: "operational",
  name: "Frete",
} as ExpenseCategoryReadModel;

const render = (editing: ExpenseCategoryReadModel | null, saving = false) =>
  renderToStaticMarkup(
    <Dialog open>
      <ExpenseCategoryForm
        editing={editing}
        feedback={null}
        onCancel={noop}
        onDraftChange={noop}
        onSave={save}
        saving={saving}
      />
    </Dialog>
  );

const submitButton = (markup: string): string => {
  const tags = markup.match(/<button[^>]*type="submit"[^>]*>[^<]*<\/button>/g);
  expect(tags).toHaveLength(1);
  return tags?.[0] ?? "";
};

describe("the submit button of the category form", () => {
  it("editing says 'Salvar alterações', and still submits", () => {
    const button = submitButton(render(freight));
    expect(button).toContain(">Salvar alterações</button>");
    expect(button).toContain('type="submit"');
  });

  it("creating says 'Adicionar categoria', and still submits", () => {
    const button = submitButton(render(null));
    expect(button).toContain(">Adicionar categoria</button>");
    expect(button).toContain('type="submit"');
  });

  it("never says 'Salvar' alone", () => {
    expect(render(freight)).not.toContain(">Salvar</button>");
    expect(render(null)).not.toContain(">Salvar</button>");
  });

  it.each([
    ["creating", null],
    ["editing", freight],
  ])(
    "%s while sending says 'Salvando…' and does not take a second send",
    (_, editing) => {
      const button = submitButton(render(editing, true));
      expect(button).toContain(">Salvando…</button>");
      expect(button).toMatch(DISABLED_ATTRIBUTE);
      expect(button).not.toContain("Adicionar categoria");
      expect(button).not.toContain("Salvar alterações");
    }
  );

  it("offline keeps the resting label, aria-disabled and the reason", () => {
    connection.online = false;
    try {
      const button = submitButton(render(null));
      expect(button).toContain(">Adicionar categoria</button>");
      expect(button).toContain('aria-disabled="true"');
      expect(button).toContain("aria-describedby=");
      expect(button).not.toContain("Salvando");
    } finally {
      connection.online = true;
    }
  });
});
