// @vitest-environment happy-dom
import type { CategoryReadModel, ProductReadModel } from "@polaris/contracts";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductListStatus } from "./product-list";
import { useProductsData } from "./use-products-data";

const listLocalProducts = vi.fn();
const listLocalCategories = vi.fn();
const pendingProducts = vi.fn();

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../lib/read-with-retry", () => ({ readWithRetry: vi.fn() }));
vi.mock("./local-products", () => ({
  listLocalCategories: (...args: unknown[]) => listLocalCategories(...args),
  listLocalProducts: (...args: unknown[]) => listLocalProducts(...args),
}));
vi.mock("../offline/product-create", () => ({
  pendingProducts: (...args: unknown[]) => pendingProducts(...args),
}));

type Workspace = NonNullable<Parameters<typeof useProductsData>[0]>;

const ORGANIZATION_ID = "org-a";

function workspaceWith(rows: ReturnType<typeof vi.fn>) {
  return {
    runtime: {
      localDataChanged: vi.fn(),
      refreshCounts: vi.fn(() => Promise.resolve()),
    },
    stores: { outbox: {}, writer: { rows } },
  } as unknown as Workspace;
}

beforeEach(() => {
  listLocalProducts.mockReset();
  listLocalCategories.mockReset();
  pendingProducts.mockReset();
  listLocalProducts.mockReturnValue([{ id: "p" } as ProductReadModel]);
  listLocalCategories.mockReturnValue([{ id: "c" } as CategoryReadModel]);
  pendingProducts.mockResolvedValue([]);
});

afterEach(cleanup);

describe("useProductsData com a cópia do aparelho", () => {
  it("antes da primeira leitura terminar, a tela está carregando e não mostra a lista vazia", () => {
    const workspace = workspaceWith(
      vi.fn(() => new Promise<never>(() => undefined))
    );
    const seen: boolean[] = [];

    renderHook(() => {
      const data = useProductsData(workspace, ORGANIZATION_ID, "active");
      seen.push(data.isLoading);
      return data;
    });

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });

  it("uma leitura que acerta depois de uma que falhou tira a mensagem de erro", async () => {
    const rows = vi
      .fn()
      .mockRejectedValueOnce(new Error("disk"))
      .mockResolvedValue([]);
    const workspace = workspaceWith(rows);
    const hook = renderHook(
      ({ status }: { status: ProductListStatus }) =>
        useProductsData(workspace, ORGANIZATION_ID, status),
      { initialProps: { status: "active" as ProductListStatus } }
    );
    await waitFor(() => expect(hook.result.current.loadError).not.toBeNull());

    hook.rerender({ status: "archived" });

    await waitFor(() => expect(hook.result.current.loadError).toBeNull());
    expect(hook.result.current.products).toHaveLength(1);
  });

  it("refresh com a cópia do aparelho responde que leu (true), para quem o chamou seguir", async () => {
    const workspace = workspaceWith(vi.fn(() => Promise.resolve([])));
    const hook = renderHook(() =>
      useProductsData(workspace, ORGANIZATION_ID, "active")
    );
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));

    await expect(hook.result.current.refresh()).resolves.toBe(true);
  });
});
