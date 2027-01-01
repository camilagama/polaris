// @vitest-environment happy-dom
import type { CategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CategoryList } from "./category-list";

const category = (status: CategoryReadModel["status"]): CategoryReadModel => ({
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Camisetas",
  organizationId: "org",
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
});

const noop = () => undefined;

function row(
  status: CategoryReadModel["status"],
  tab: CategoryReadModel["status"] = status
) {
  render(
    <CategoryList
      categories={[category(status)]}
      isLoading={false}
      onArchive={noop}
      onDelete={noop}
      onDeleteCancel={noop}
      onDeleteStart={noop}
      online
      onRenameStart={noop}
      onRestore={noop}
      pendingAction={null}
      pendingDeleteId={null}
      status={tab}
    />
  );
  return screen.getByRole("listitem");
}

const badges = (element: HTMLElement) =>
  [...element.querySelectorAll('[data-slot="badge"]')].map((badge) => [
    badge.getAttribute("data-variant"),
    badge.textContent,
  ]);

afterEach(cleanup);

describe("o estado na linha da categoria", () => {
  it("ativa: sem selo, e 'Ativa' só para o leitor de tela no lugar dele", () => {
    const line = row("active");
    expect(badges(line)).toEqual([]);
    const state = screen.getByText("Ativa");
    expect(state.classList.contains("sr-only")).toBe(true);
    expect(state.closest('[aria-hidden="true"]')).toBeNull();
    expect(state.nextElementSibling?.textContent).toContain("Atualizada em");
  });

  it.each([
    ["archived", "secondary", "Arquivada"],
    ["deleted", "destructive", "Excluída"],
  ] as const)("%s mantém o selo, variante %s", (status, variant, text) => {
    expect(badges(row(status))).toEqual([[variant, text]]);
  });

  it("olha o estado da categoria, não a aba: arquivada listada em Ativas mantém o selo", () => {
    expect(badges(row("archived", "active"))).toEqual([
      ["secondary", "Arquivada"],
    ]);
  });

  it("olha o estado da categoria, não a aba: ativa listada em Arquivadas segue sem selo", () => {
    expect(badges(row("active", "archived"))).toEqual([]);
  });
});

describe("o esqueleto tem a forma da linha que vem", () => {
  const loadingPills = (tab: CategoryReadModel["status"]) => {
    const { container } = render(
      <CategoryList
        categories={[]}
        isLoading
        onArchive={noop}
        onDelete={noop}
        onDeleteCancel={noop}
        onDeleteStart={noop}
        onRenameStart={noop}
        onRestore={noop}
        online
        pendingAction={null}
        pendingDeleteId={null}
        status={tab}
      />
    );
    const ghost = container.querySelector(
      '[data-slot="category-row-skeleton"]'
    );
    expect(ghost).not.toBeNull();
    return ghost?.querySelectorAll(".rounded-full").length;
  };

  it("em Ativas não desenha a pílula do selo", () => {
    expect(loadingPills("active")).toBe(0);
  });

  it.each(["archived", "deleted"] as const)("em %s desenha a pílula", (tab) => {
    expect(loadingPills(tab)).toBe(1);
  });
});
