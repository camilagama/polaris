// @vitest-environment happy-dom
import type { CategoryReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatInstantDay } from "@/lib/format";
import { CategoryList } from "./category-list";

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

const category = (
  n: number,
  name: string,
  status: CategoryReadModel["status"] = "active"
): CategoryReadModel => ({
  archivedAt: null,
  createdAt: "2026-10-01T15:00:00.000Z",
  deletedAt: null,
  id: `0199c2d0-0000-7000-8000-0000000000${40 + n}`,
  name,
  organizationId: "org",
  status,
  updatedAt: "2026-10-20T15:00:00.000Z",
});

const shirts = category(1, "Camisetas");
const shoes = category(2, "Calçados");

const noop = () => undefined;
type Props = ComponentProps<typeof CategoryList>;
const base: Props = {
  categories: [shirts, shoes],
  isLoading: false,
  onArchive: noop,
  onDelete: noop,
  onDeleteCancel: noop,
  onDeleteStart: noop,
  online: true,
  onRenameStart: noop,
  onRestore: noop,
  pendingAction: null,
  pendingDeleteId: null,
  status: "active",
};

/** The page's part of the removal: which row is asking. */
function AskingList() {
  const [asking, setAsking] = useState<string | null>(null);
  const keep = useCallback(() => setAsking(null), []);
  const ask = useCallback(
    (chosen: CategoryReadModel) => setAsking(chosen.id),
    []
  );
  return (
    <CategoryList
      {...base}
      onDeleteCancel={keep}
      onDeleteStart={ask}
      pendingDeleteId={asking}
    />
  );
}

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

const rowOf = (name: string) => {
  const row = screen.getByText(name).closest("li");
  if (!row) {
    throw new Error(`no row for ${name}`);
  }
  return row;
};

configure({ asyncUtilTimeout: 10_000 });

afterEach(cleanup);

describe("o menu de uma categoria sem conexão", { timeout: 30_000 }, () => {
  it.each([
    ["Arquivar", "active"],
    ["Restaurar", "archived"],
  ] as const)(
    "'%s' fica desligado e aponta o motivo; com conexão, não",
    async (item, status) => {
      const user = userEvent.setup();
      const categories = [category(1, "Camisetas", status)];
      const { rerender } = render(
        <CategoryList {...base} categories={categories} online={false} />
      );
      await user.click(button("Mais ações para Camisetas"));
      const off = await screen.findByRole("menuitem", { name: item });
      expect(off.getAttribute("aria-disabled")).toBe("true");
      expect(off.getAttribute("aria-describedby")).toBe(
        "connection-required-text"
      );

      rerender(<CategoryList {...base} categories={categories} online />);
      const on = screen.getByRole("menuitem", { name: item });
      expect(on.getAttribute("aria-disabled")).not.toBe("true");
      expect(on.getAttribute("aria-describedby")).toBeNull();
    }
  );
});

describe("a confirmação de exclusão", { timeout: 30_000 }, () => {
  it("'Manter categoria' fecha a pergunta e devolve o foco ao menu da linha", async () => {
    const user = userEvent.setup();
    render(<AskingList />);
    await user.click(button("Mais ações para Calçados"));
    await user.click(await screen.findByRole("menuitem", { name: "Excluir…" }));
    await user.click(
      await screen.findByRole("button", { name: "Manter categoria" })
    );

    expect(screen.queryByRole("group")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(button("Mais ações para Calçados"))
    );
  });

  it("enquanto exclui, os dois botões esperam e um segundo toque não envia de novo", async () => {
    const onDelete = vi.fn();
    const user = userEvent.setup();
    render(
      <CategoryList
        {...base}
        onDelete={onDelete}
        pendingAction={`delete:${shoes.id}`}
        pendingDeleteId={shoes.id}
      />
    );

    await user.click(button("Excluir categoria"));
    expect(onDelete).not.toHaveBeenCalled();
    expect(button("Excluir categoria").disabled).toBe(true);
    expect(button("Manter categoria").disabled).toBe(true);
  });
});

describe("o que a linha diz", () => {
  it("'Atualizada em' mostra o dia da última mudança, não o da criação", () => {
    render(<CategoryList {...base} categories={[shirts]} />);
    const row = rowOf("Camisetas");
    expect(row.textContent).toContain(
      `Atualizada em ${formatInstantDay(shirts.updatedAt)}`
    );
    expect(row.textContent).not.toContain(formatInstantDay(shirts.createdAt));
  });

  it("'Atualizando…' aparece só na linha que está em andamento", () => {
    const { rerender } = render(<CategoryList {...base} />);
    expect(screen.queryByText("Atualizando…")).toBeNull();

    rerender(<CategoryList {...base} pendingAction={`archive:${shirts.id}`} />);
    expect(within(rowOf("Camisetas")).getByText("Atualizando…")).toBeTruthy();
    expect(within(rowOf("Calçados")).queryByText("Atualizando…")).toBeNull();
  });
});
