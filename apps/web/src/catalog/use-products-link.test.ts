// @vitest-environment happy-dom
import type {
  LocalProductReadModel,
  ProductReadModel,
} from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "./product-commands";
import {
  PRODUCT_LINK_NOT_FOUND,
  productLinkFailure,
} from "./products-link-model";
import { useProductsLink } from "./use-products-link";

const listProducts = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      list: (input: unknown) => listProducts(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const ORG = "org-a";
const PRODUCT_ID = "0199c2d0-0000-7000-8000-000000000021";
const VARIANT_ID = "0199c2d0-0000-7000-8000-000000000022";

const productOf = (id: string, status: ProductReadModel["status"] = "active") =>
  ({ id, status }) as unknown as ProductReadModel;

const answer = (...products: ProductReadModel[]) => ({ products });

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function makeHandlers() {
  return {
    onArchived: vi.fn(),
    onImport: vi.fn(),
    onNew: vi.fn(),
    onNotice: vi.fn(),
    onProduct: vi.fn(),
    onReadFailed: vi.fn(),
  };
}

const open = (search: string) =>
  window.history.replaceState(null, "", `/products${search}`);

const flush = () =>
  act(async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
  });

interface Props {
  handlers: ReturnType<typeof makeHandlers>;
  organizationId: string;
}

function mount(handlers: Props["handlers"], workspace: Workspace = null) {
  return renderHook(
    (props: Props) =>
      useProductsLink(workspace, props.organizationId, props.handlers),
    { initialProps: { handlers, organizationId: ORG } }
  );
}

afterEach(() => {
  cleanup();
  open("");
});

beforeEach(() => {
  listProducts.mockReset();
  listProducts.mockResolvedValue(answer(productOf(PRODUCT_ID)));
});

describe("useProductsLink", () => {
  it.each([
    ["?novo=1", "onNew"],
    ["?importar=1", "onImport"],
    ["?arquivados=1", "onArchived"],
  ] as const)(
    "%s calls only %s, once, without reading a product",
    async (search, name) => {
      open(search);
      const handlers = makeHandlers();
      mount(handlers);
      await flush();
      for (const [key, handler] of Object.entries(handlers)) {
        expect(handler).toHaveBeenCalledTimes(key === name ? 1 : 0);
      }
      expect(listProducts).not.toHaveBeenCalled();
    }
  );

  it.each([[""], ["?produto=nao-e-uuid"]])(
    "calls nothing and reads nothing for the address %j",
    async (search) => {
      open(search);
      const handlers = makeHandlers();
      mount(handlers);
      await flush();
      for (const handler of Object.values(handlers)) {
        expect(handler).not.toHaveBeenCalled();
      }
      expect(listProducts).not.toHaveBeenCalled();
    }
  );

  it("opens the product of the address, with the variant in lowercase", async () => {
    open(
      `?produto=${PRODUCT_ID.toUpperCase()}&variante=${VARIANT_ID.toUpperCase()}`
    );
    const found = productOf(PRODUCT_ID);
    listProducts.mockResolvedValue(answer(productOf("outro"), found));
    const handlers = makeHandlers();
    mount(handlers);
    await waitFor(() => expect(handlers.onProduct).toHaveBeenCalledTimes(1));
    expect(listProducts).toHaveBeenCalledWith({
      organizationId: ORG,
      status: "all",
    });
    expect(handlers.onProduct).toHaveBeenCalledWith(found, VARIANT_ID);
    expect(handlers.onNotice).not.toHaveBeenCalled();
  });

  it("opens the product with a null variant when the address names none", async () => {
    open(`?produto=${PRODUCT_ID}`);
    const found = productOf(PRODUCT_ID);
    listProducts.mockResolvedValue(answer(found));
    const handlers = makeHandlers();
    mount(handlers);
    await waitFor(() => expect(handlers.onProduct).toHaveBeenCalledTimes(1));
    expect(handlers.onProduct).toHaveBeenCalledWith(found, null);
  });

  it.each([
    ["a removed product", [productOf(PRODUCT_ID, "deleted")]],
    ["an id that is not in the list", [productOf("outro")]],
    ["an empty list", []],
  ])("says the product was not found for %s", async (_name, products) => {
    open(`?produto=${PRODUCT_ID}`);
    listProducts.mockResolvedValue(answer(...products));
    const handlers = makeHandlers();
    mount(handlers);
    await waitFor(() => expect(handlers.onNotice).toHaveBeenCalledTimes(1));
    expect(handlers.onNotice).toHaveBeenCalledWith(PRODUCT_LINK_NOT_FOUND);
    expect(handlers.onProduct).not.toHaveBeenCalled();
    expect(handlers.onReadFailed).not.toHaveBeenCalled();
  });

  it("reports a failed read, reads again on retry and opens the product once", async () => {
    open(`?produto=${PRODUCT_ID}`);
    const cause = new Error("offline");
    listProducts.mockRejectedValueOnce(cause);
    const found = productOf(PRODUCT_ID);
    listProducts.mockResolvedValue(answer(found));
    const handlers = makeHandlers();
    const { result } = mount(handlers);
    await waitFor(() => expect(handlers.onReadFailed).toHaveBeenCalledTimes(1));
    expect(handlers.onReadFailed).toHaveBeenCalledWith(
      productLinkFailure(cause)
    );
    expect(handlers.onProduct).not.toHaveBeenCalled();
    expect(handlers.onNotice).not.toHaveBeenCalled();
    expect(listProducts).toHaveBeenCalledTimes(1);

    act(() => result.current.retry());
    await waitFor(() => expect(handlers.onProduct).toHaveBeenCalledTimes(1));
    expect(handlers.onProduct).toHaveBeenCalledWith(found, null);
    expect(listProducts).toHaveBeenCalledTimes(2);

    act(() => result.current.retry());
    await flush();
    expect(listProducts).toHaveBeenCalledTimes(2);
    expect(handlers.onProduct).toHaveBeenCalledTimes(1);
  });

  it("offers a new try when the read is refused with a code the screen does not name", async () => {
    open(`?produto=${PRODUCT_ID}`);
    listProducts.mockRejectedValueOnce({ code: "BAD_REQUEST" });
    const handlers = makeHandlers();
    mount(handlers);
    await waitFor(() => expect(handlers.onReadFailed).toHaveBeenCalledTimes(1));
    expect(handlers.onReadFailed).toHaveBeenCalledWith({
      message: "Não foi possível abrir o produto. Tente novamente.",
      retryable: true,
    });
  });

  it("reads again after a failed read when the organization changes", async () => {
    open(`?produto=${PRODUCT_ID}`);
    listProducts.mockRejectedValueOnce(new Error("offline"));
    const found = productOf(PRODUCT_ID);
    listProducts.mockResolvedValue(answer(found));
    const handlers = makeHandlers();
    const { rerender } = mount(handlers);
    await waitFor(() => expect(handlers.onReadFailed).toHaveBeenCalledTimes(1));
    rerender({ handlers, organizationId: "org-b" });
    await waitFor(() => expect(handlers.onProduct).toHaveBeenCalledTimes(1));
    expect(listProducts).toHaveBeenLastCalledWith({
      organizationId: "org-b",
      status: "all",
    });
  });

  it("does not treat the address again when the organization changes", async () => {
    open("?novo=1");
    const handlers = makeHandlers();
    const { rerender } = mount(handlers);
    await flush();
    rerender({ handlers, organizationId: "org-b" });
    await flush();
    expect(handlers.onNew).toHaveBeenCalledTimes(1);
  });

  it("does not read the product again when the organization changes after it opened", async () => {
    open(`?produto=${PRODUCT_ID}`);
    const handlers = makeHandlers();
    const { rerender } = mount(handlers);
    await waitFor(() => expect(handlers.onProduct).toHaveBeenCalledTimes(1));
    rerender({ handlers, organizationId: "org-b" });
    await flush();
    expect(listProducts).toHaveBeenCalledTimes(1);
    expect(handlers.onProduct).toHaveBeenCalledTimes(1);
  });

  it("ignores the answer of a screen that already left", async () => {
    open(`?produto=${PRODUCT_ID}`);
    const read = deferred<{ products: ProductReadModel[] }>();
    listProducts.mockReturnValue(read.promise);
    const handlers = makeHandlers();
    const { unmount } = mount(handlers);
    await flush();
    expect(listProducts).toHaveBeenCalledTimes(1);
    unmount();
    read.resolve(answer(productOf(PRODUCT_ID)));
    await flush();
    for (const handler of Object.values(handlers)) {
      expect(handler).not.toHaveBeenCalled();
    }
  });

  it("ignores the failure of a screen that already left", async () => {
    open(`?produto=${PRODUCT_ID}`);
    const read = deferred<{ products: ProductReadModel[] }>();
    listProducts.mockReturnValue(read.promise);
    const handlers = makeHandlers();
    const { unmount } = mount(handlers);
    await flush();
    expect(listProducts).toHaveBeenCalledTimes(1);
    unmount();
    read.reject(new Error("offline"));
    await flush();
    for (const handler of Object.values(handlers)) {
      expect(handler).not.toHaveBeenCalled();
    }
  });

  it("calls the newest handlers, not the ones of the first render", async () => {
    open(`?produto=${PRODUCT_ID}`);
    const read = deferred<{ products: ProductReadModel[] }>();
    listProducts.mockReturnValue(read.promise);
    const first = makeHandlers();
    const newest = makeHandlers();
    const { rerender } = mount(first);
    await flush();
    rerender({ handlers: newest, organizationId: ORG });
    const found = productOf(PRODUCT_ID);
    read.resolve(answer(found));
    await waitFor(() => expect(newest.onProduct).toHaveBeenCalledTimes(1));
    expect(newest.onProduct).toHaveBeenCalledWith(found, null);
    expect(first.onProduct).not.toHaveBeenCalled();
    expect(listProducts).toHaveBeenCalledTimes(1);
  });

  it("opens the product from the rows of this device, without asking the server", async () => {
    open(`?produto=${PRODUCT_ID}`);
    const row: LocalProductReadModel = {
      archivedAt: null,
      categoryId: null,
      deletedAt: null,
      description: null,
      id: PRODUCT_ID,
      name: "Camiseta",
      updatedAt: "2026-10-14T12:00:00.000Z",
      version: 1,
    };
    const rows = vi.fn().mockResolvedValue([row]);
    const workspace = {
      stores: { writer: { rows } },
    } as unknown as Workspace;
    const handlers = makeHandlers();
    mount(handlers, workspace);
    await waitFor(() => expect(handlers.onProduct).toHaveBeenCalledTimes(1));
    expect(rows).toHaveBeenCalledWith("products");
    expect(handlers.onProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        id: PRODUCT_ID,
        organizationId: ORG,
        status: "active",
      }),
      null
    );
    expect(listProducts).not.toHaveBeenCalled();
  });

  it("opens an archived product from the rows of this device, without asking the server", async () => {
    open(`?produto=${PRODUCT_ID}`);
    const archived: LocalProductReadModel = {
      archivedAt: "2026-10-20T09:00:00.000Z",
      categoryId: null,
      deletedAt: null,
      description: null,
      id: PRODUCT_ID,
      name: "Camiseta antiga",
      updatedAt: "2026-10-20T09:00:00.000Z",
      version: 2,
    };
    const active: LocalProductReadModel = {
      ...archived,
      archivedAt: null,
      id: "0199c2d0-0000-7000-8000-000000000023",
      name: "Camiseta",
    };
    const rows = vi.fn().mockResolvedValue([active, archived]);
    const workspace = {
      stores: { writer: { rows } },
    } as unknown as Workspace;
    const handlers = makeHandlers();
    mount(handlers, workspace);
    await waitFor(() => expect(handlers.onProduct).toHaveBeenCalledTimes(1));
    expect(rows).toHaveBeenCalledWith("products");
    expect(handlers.onProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        id: PRODUCT_ID,
        name: "Camiseta antiga",
        organizationId: ORG,
        status: "archived",
      }),
      null
    );
    expect(handlers.onNotice).not.toHaveBeenCalled();
    expect(listProducts).not.toHaveBeenCalled();
  });
});

describe("useProductsLink com ?importar=entrada", () => {
  it("chama só onImport, uma vez, com o modo de entrada e sem ler produto", async () => {
    open("?importar=entrada");
    const handlers = makeHandlers();
    mount(handlers);
    await flush();
    for (const [key, handler] of Object.entries(handlers)) {
      expect(handler).toHaveBeenCalledTimes(key === "onImport" ? 1 : 0);
    }
    expect(handlers.onImport).toHaveBeenCalledWith("receipts");
    expect(listProducts).not.toHaveBeenCalled();
  });

  it("?importar=1 chama onImport com o modo de cadastro", async () => {
    open("?importar=1");
    const handlers = makeHandlers();
    mount(handlers);
    await flush();
    expect(handlers.onImport).toHaveBeenCalledWith("products");
  });
});
