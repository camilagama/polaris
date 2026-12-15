import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { ExpenseCategoriesPanel } from "./expense-categories-panel";
import { ExpenseRulesPanel } from "./expense-rules-panel";

vi.mock("../lib/orpc", () => ({ orpcClient: { expense: {} } }));

const category: ExpenseCategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  groupKey: "operational",
  id: "0199c2d0-0000-7000-8000-000000000002",
  name: "Aluguel",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  status: "active",
  systemKey: null,
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

const noopAsync = () => Promise.resolve();
const noopRead = () => Promise.resolve(true);
const noop = () => undefined;
const ROOT_CLASS = /^<[a-z]+[^>]*? class="([^"]*)"/;

function categoriesHtml(isLoading: boolean): string {
  return renderToStaticMarkup(
    <ExpenseCategoriesPanel
      onReload={noopRead}
      onUpsert={noop}
      organizationId={category.organizationId}
      state={{
        categories: isLoading ? [] : [category],
        error: null,
        isLoading,
      }}
    />
  );
}

function rulesHtml(): string {
  return renderToStaticMarkup(
    <ExpenseRulesPanel
      categories={[category]}
      enabled={false}
      onChanged={noopAsync}
      organizationId={category.organizationId}
      today="2026-10-20"
    />
  );
}

function rootClassOf(html: string): string {
  const match = ROOT_CLASS.exec(html);
  return match?.[1] ?? "";
}

describe("a largura das abas Categorias e Recorrentes de Despesas", () => {
  it("a raiz de Categorias carrega a moldura de 56 rem, com a lista pronta e carregando", () => {
    expect(REGISTRY_LIST_WIDTH).toBe("max-w-4xl");
    for (const isLoading of [false, true]) {
      expect(rootClassOf(categoriesHtml(isLoading)).split(" ")).toContain(
        REGISTRY_LIST_WIDTH
      );
    }
  });

  it("a raiz de Recorrentes carrega a moldura de 56 rem", () => {
    const html = rulesHtml();
    expect(html).toContain('data-block="plain"');
    expect(rootClassOf(html).split(" ")).toContain(REGISTRY_LIST_WIDTH);
  });
});
