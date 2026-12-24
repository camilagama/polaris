// @vitest-environment happy-dom
import type { CategoryReadModel, ProductReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductListStatus } from "./product-list";
import { useProductsData } from "./use-products-data";

const productList = vi.fn();
const categoryList = vi.fn();
const listLocalProducts = vi.fn();
const listLocalCategories = vi.fn();
const pendingProducts = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    category: {
      list: (input: unknown, options: unknown) => categoryList(input, options),
    },
    product: {
      list: (input: unknown, options: unknown) => productList(input, options),
    },
  },
}));

const readOptions: Array<{ isCurrent?: () => boolean } | undefined> = [];

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (
    read: (signal: AbortSignal) => Promise<unknown>,
    options?: { isCurrent?: () => boolean }
  ) => {
    readOptions.push(options);
    return read(new AbortController().signal);
  },
}));

vi.mock("./local-products", () => ({
  listLocalCategories: (...args: unknown[]) => listLocalCategories(...args),
  listLocalProducts: (...args: unknown[]) => listLocalProducts(...args),
}));

vi.mock("../offline/product-create", () => ({
  pendingProducts: (...args: unknown[]) => pendingProducts(...args),
}));

type Workspace = Parameters<typeof useProductsData>[0];

const ORGANIZATION_ID = "org-a";

const productOf = (id: string) => ({ id }) as unknown as ProductReadModel;
const categoryOf = (id: string) => ({ id }) as unknown as CategoryReadModel;

const idsOf = (items: readonly { id: string }[]) => items.map(({ id }) => id);

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const serverProducts = (...ids: string[]) => ({ products: ids.map(productOf) });
const serverCategories = (...ids: string[]) => ({
  categories: ids.map(categoryOf),
});

const productRows = [{ rows: "products" }];
const categoryRows = [{ rows: "categories" }];
const variantRows = [{ rows: "variants" }];
const rowsOf: Record<string, unknown[]> = {
  categories: categoryRows,
  products: productRows,
  variants: variantRows,
};
const localProducts = [productOf("local-product")];
const localCategories = [categoryOf("local-category")];

function makeWorkspace() {
  const rows = vi.fn(async (name: string) => rowsOf[name]);
  const refreshCounts = vi.fn(async () => undefined);
  const localDataChanged = vi.fn();
  const workspace = {
    runtime: { localDataChanged, refreshCounts },
    stores: { outbox: { snapshot: vi.fn() }, writer: { rows } },
  } as unknown as NonNullable<Workspace>;
  return { localDataChanged, refreshCounts, rows, workspace };
}

function renderData(
  initial: { status: ProductListStatus; workspace: Workspace } = {
    status: "active",
    workspace: null,
  }
) {
  return renderHook(
    ({ status, workspace }) =>
      useProductsData(workspace, ORGANIZATION_ID, status),
    { initialProps: initial }
  );
}

afterEach(cleanup);

beforeEach(() => {
  readOptions.length = 0;
  for (const mock of [
    productList,
    categoryList,
    listLocalProducts,
    listLocalCategories,
    pendingProducts,
  ]) {
    mock.mockReset();
  }
  productList.mockResolvedValue(serverProducts("server-product"));
  categoryList.mockResolvedValue(serverCategories("server-category"));
  listLocalProducts.mockReturnValue(localProducts);
  listLocalCategories.mockReturnValue(localCategories);
  pendingProducts.mockResolvedValue([]);
});

describe("useProductsData, without the offline runtime (the server)", () => {
  it("starts loading with an empty list, then shows what the server answered, reading the categories with status all", async () => {
    const { result } = renderData();
    expect(result.current.isLoading).toBe(true);
    expect(result.current.products).toEqual([]);

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(productList).toHaveBeenCalledTimes(1);
    expect(productList).toHaveBeenCalledWith(
      { organizationId: ORGANIZATION_ID, status: "active", withVariants: true },
      { signal: expect.any(AbortSignal) }
    );
    expect(categoryList).toHaveBeenCalledWith(
      { organizationId: ORGANIZATION_ID, status: "all" },
      { signal: expect.any(AbortSignal) }
    );
    expect(idsOf(result.current.products)).toEqual(["server-product"]);
    expect(idsOf(result.current.categories)).toEqual(["server-category"]);
    expect(result.current.loadError).toBeNull();
  });

  it("shows the error message and stops loading when a read fails", async () => {
    const cause = new Error("falhou");
    categoryList.mockRejectedValue(cause);

    const { result } = renderData();
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.loadError).toBe(
      "Não foi possível carregar os produtos. Tente novamente."
    );
  });

  it("reads the products of the new status and the categories with status all again, loading in place of the old message", async () => {
    productList.mockRejectedValueOnce(new Error("falhou"));
    const { result, rerender } = renderData();
    await waitFor(() => expect(result.current.loadError).not.toBeNull());

    const pendingProductsRead = deferred<ReturnType<typeof serverProducts>>();
    productList.mockReturnValueOnce(pendingProductsRead.promise);
    rerender({ status: "archived", workspace: null });

    await waitFor(() => expect(result.current.isLoading).toBe(true));
    expect(result.current.loadError).toBeNull();
    expect(productList).toHaveBeenLastCalledWith(
      {
        organizationId: ORGANIZATION_ID,
        status: "archived",
        withVariants: true,
      },
      { signal: expect.any(AbortSignal) }
    );
    expect(categoryList).toHaveBeenLastCalledWith(
      { organizationId: ORGANIZATION_ID, status: "all" },
      { signal: expect.any(AbortSignal) }
    );

    await act(async () => {
      pendingProductsRead.resolve(serverProducts("archived-product"));
      await pendingProductsRead.promise;
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(idsOf(result.current.products)).toEqual(["archived-product"]);
  });

  it("ignores the answer of a read that was superseded by a newer one", async () => {
    const first = deferred<ReturnType<typeof serverProducts>>();
    const second = deferred<ReturnType<typeof serverProducts>>();
    productList
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result, rerender } = renderData();
    rerender({ status: "archived", workspace: null });
    await waitFor(() => expect(productList).toHaveBeenCalledTimes(2));

    expect(readOptions.map((options) => options?.isCurrent?.())).toEqual([
      false,
      false,
      true,
      true,
    ]);

    await act(async () => {
      second.resolve(serverProducts("second"));
      await second.promise;
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(idsOf(result.current.products)).toEqual(["second"]);

    await act(async () => {
      first.resolve(serverProducts("first"));
      await first.promise;
    });
    expect(idsOf(result.current.products)).toEqual(["second"]);
  });

  it("keeps loading while only a superseded read has answered", async () => {
    const first = deferred<ReturnType<typeof serverProducts>>();
    const second = deferred<ReturnType<typeof serverProducts>>();
    productList
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result, rerender } = renderData();
    rerender({ status: "archived", workspace: null });
    await waitFor(() => expect(productList).toHaveBeenCalledTimes(2));

    await act(async () => {
      first.resolve(serverProducts("first"));
      await first.promise;
    });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.products).toEqual([]);
  });

  it("does not show the failure of a superseded read", async () => {
    const first = deferred<ReturnType<typeof serverProducts>>();
    const second = deferred<ReturnType<typeof serverProducts>>();
    productList
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result, rerender } = renderData();
    rerender({ status: "archived", workspace: null });
    await waitFor(() => expect(productList).toHaveBeenCalledTimes(2));

    await act(async () => {
      second.resolve(serverProducts("second"));
      await second.promise;
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => {
      first.reject(new Error("velha"));
      await first.promise.catch(() => undefined);
    });

    expect(result.current.loadError).toBeNull();
    expect(idsOf(result.current.products)).toEqual(["second"]);
  });

  it("refresh reads the server again", async () => {
    const { result } = renderData();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(productList).toHaveBeenCalledTimes(1);

    productList.mockResolvedValue(serverProducts("changed"));
    act(() => {
      result.current.refresh();
    });

    await waitFor(() => expect(productList).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(idsOf(result.current.products)).toEqual(["changed"])
    );
  });
});

describe("useProductsData, with the offline runtime ready (this device)", () => {
  it("reads the local rows, never the server, and keys the sync state by productId", async () => {
    const { rows, workspace } = makeWorkspace();
    pendingProducts.mockResolvedValue([
      { code: null, productId: "p-1", state: "pending" },
      { code: "x", productId: "p-2", state: "rejected" },
    ]);

    const { result } = renderData({ status: "archived", workspace });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(productList).not.toHaveBeenCalled();
    expect(categoryList).not.toHaveBeenCalled();
    expect(pendingProducts).toHaveBeenCalledWith(workspace.stores.outbox);
    expect(rows).toHaveBeenCalledWith("products");
    expect(rows).toHaveBeenCalledWith("categories");
    expect(listLocalProducts).toHaveBeenCalledWith(
      productRows,
      ORGANIZATION_ID,
      "archived",
      variantRows
    );
    expect(listLocalCategories).toHaveBeenCalledWith(
      categoryRows,
      ORGANIZATION_ID
    );
    expect(result.current.products).toBe(localProducts);
    expect(result.current.categories).toBe(localCategories);
    expect(result.current.loadError).toBeNull();
    expect([...result.current.syncStates.keys()]).toEqual(["p-1", "p-2"]);
    expect(result.current.syncStates.get("p-2")).toMatchObject({
      code: "x",
      state: "rejected",
    });
  });

  it("shows the error message and stops loading when the local rows cannot be read", async () => {
    const { rows, workspace } = makeWorkspace();
    const cause = new Error("indexeddb");
    rows.mockRejectedValue(cause);

    const { result } = renderData({ status: "active", workspace });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.loadError).toBe(
      "Não foi possível carregar os produtos. Tente novamente."
    );
  });

  it("refresh asks the runtime to count again and to say the local data changed, without reading the server", async () => {
    const { localDataChanged, refreshCounts, workspace } = makeWorkspace();
    const { result } = renderData({ status: "active", workspace });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => {
      result.current.refresh();
    });

    expect(refreshCounts).toHaveBeenCalledTimes(1);
    expect(localDataChanged).toHaveBeenCalledTimes(1);
    expect(productList).not.toHaveBeenCalled();
    expect(categoryList).not.toHaveBeenCalled();
  });

  it("refresh ignores a failed recount and still says the local data changed", async () => {
    const { localDataChanged, refreshCounts, workspace } = makeWorkspace();
    refreshCounts.mockRejectedValue(new Error("contagem"));
    const { result } = renderData({ status: "active", workspace });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.refresh();
      await Promise.resolve();
    });

    expect(localDataChanged).toHaveBeenCalledTimes(1);
    expect(result.current.loadError).toBeNull();
  });
});

describe("useProductsData, a read of this device that a newer one superseded", () => {
  it("never replaces the list of the new status with the one of the old status", async () => {
    const { rows, workspace } = makeWorkspace();
    const slow = deferred<typeof productRows>();
    rows.mockImplementationOnce(() => slow.promise);
    listLocalProducts.mockImplementation(
      (_rows: unknown, _organizationId: string, status: string) => [
        productOf(`local-${status}`),
      ]
    );

    const { rerender, result } = renderData({ status: "active", workspace });
    rerender({ status: "archived", workspace });
    await waitFor(() =>
      expect(idsOf(result.current.products)).toEqual(["local-archived"])
    );

    await act(async () => slow.resolve(productRows));

    expect(idsOf(result.current.products)).toEqual(["local-archived"]);
    expect(listLocalProducts).not.toHaveBeenCalledWith(
      productRows,
      ORGANIZATION_ID,
      "active"
    );
  });

  it("never shows the failure of the old status on the new one", async () => {
    const { rows, workspace } = makeWorkspace();
    const slow = deferred<typeof productRows>();
    rows.mockImplementationOnce(() => slow.promise);

    const { rerender, result } = renderData({ status: "active", workspace });
    rerender({ status: "archived", workspace });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => slow.reject(new Error("disco cheio")));

    expect(result.current.loadError).toBeNull();
    expect(idsOf(result.current.products)).toEqual(["local-product"]);
  });
});
