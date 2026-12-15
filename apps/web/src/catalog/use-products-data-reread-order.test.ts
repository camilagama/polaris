// @vitest-environment happy-dom
import type { CategoryReadModel, ProductReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProductsData } from "./use-products-data";

const productList = vi.fn();
const categoryList = vi.fn();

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

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("./local-products", () => ({
  listLocalCategories: () => [],
  listLocalProducts: () => [],
}));

vi.mock("../offline/product-create", () => ({
  pendingProducts: async () => [],
}));

type Workspace = Parameters<typeof useProductsData>[0];

const productOf = (id: string) => ({ id }) as unknown as ProductReadModel;
const answerOf = (...ids: string[]) => ({ products: ids.map(productOf) });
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

function renderData(workspace: Workspace = null) {
  return renderHook(
    (props: { workspace: Workspace }) =>
      useProductsData(props.workspace, "org-a", "active"),
    { initialProps: { workspace } }
  );
}

function track(promise: Promise<boolean>) {
  const seen: { value: boolean | undefined } = { value: undefined };
  promise.then((value) => {
    seen.value = value;
  });
  return seen;
}

// the async `act` renders and runs effects only on leaving its scope, which lets the old read answer before the new effect starts
const flush = () =>
  Array.from({ length: 10 }).reduce<Promise<void>>(
    (chain) => chain.then(() => undefined),
    Promise.resolve()
  );

async function mountWithReadInTheAir() {
  const first = deferred<ReturnType<typeof answerOf>>();
  productList.mockReturnValueOnce(first.promise);
  const hook = renderData();
  await act(flush);
  expect(productList).toHaveBeenCalledTimes(1);
  return { first, hook };
}

afterEach(cleanup);

beforeEach(() => {
  productList.mockReset();
  categoryList.mockReset();
  categoryList.mockResolvedValue({
    categories: [] as CategoryReadModel[],
  });
});

describe("useProductsData, who waits for a reread", () => {
  it("is not answered by a read that was already in the air and answers before the new one starts", async () => {
    const { first, hook } = await mountWithReadInTheAir();
    const second = deferred<ReturnType<typeof answerOf>>();
    productList.mockReturnValueOnce(second.promise);

    let asked: ReturnType<typeof track> = { value: undefined };
    await act(async () => {
      asked = track(hook.result.current.refresh());
      first.resolve(answerOf("before-the-change"));
      await flush();
    });
    await act(flush);

    expect(productList).toHaveBeenCalledTimes(2);
    expect(asked.value).toBeUndefined();

    await act(async () => {
      second.resolve(answerOf("after-the-change"));
      await flush();
    });

    expect(asked.value).toBe(true);
    expect(idsOf(hook.result.current.products)).toEqual(["after-the-change"]);
  });

  it("answers false when the newer read fails", async () => {
    const { first, hook } = await mountWithReadInTheAir();
    const second = deferred<ReturnType<typeof answerOf>>();
    productList.mockReturnValueOnce(second.promise);

    let asked: ReturnType<typeof track> = { value: undefined };
    await act(async () => {
      asked = track(hook.result.current.refresh());
      first.resolve(answerOf("before-the-change"));
      await flush();
    });
    await act(flush);
    expect(asked.value).toBeUndefined();

    await act(async () => {
      second.reject(new Error("falhou"));
      await flush();
    });

    expect(asked.value).toBe(false);
  });

  it("gives two requests in a row the result of the newest read", async () => {
    const { first, hook } = await mountWithReadInTheAir();
    const second = deferred<ReturnType<typeof answerOf>>();
    productList.mockReturnValueOnce(second.promise);

    let one: ReturnType<typeof track> = { value: undefined };
    let two: ReturnType<typeof track> = { value: undefined };
    await act(async () => {
      one = track(hook.result.current.refresh());
      two = track(hook.result.current.refresh());
      first.resolve(answerOf("before-the-change"));
      await flush();
    });
    await act(flush);

    expect(productList).toHaveBeenCalledTimes(2);
    expect([one.value, two.value]).toEqual([undefined, undefined]);

    await act(async () => {
      second.resolve(answerOf("newest"));
      await flush();
    });

    expect([one.value, two.value]).toEqual([true, true]);
  });

  it("answers the first request with the read that started after it and the second with the one after that", async () => {
    const { first, hook } = await mountWithReadInTheAir();
    const second = deferred<ReturnType<typeof answerOf>>();
    const third = deferred<ReturnType<typeof answerOf>>();
    productList
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);

    let one: ReturnType<typeof track> = { value: undefined };
    act(() => {
      one = track(hook.result.current.refresh());
    });
    await act(flush);
    let two: ReturnType<typeof track> = { value: undefined };
    await act(async () => {
      two = track(hook.result.current.refresh());
      second.resolve(answerOf("second"));
      await flush();
    });
    await act(flush);
    first.resolve(answerOf("first"));

    expect(productList).toHaveBeenCalledTimes(3);
    expect([one.value, two.value]).toEqual([true, undefined]);

    await act(async () => {
      third.resolve(answerOf("third"));
      await flush();
    });

    expect([one.value, two.value]).toEqual([true, true]);
    expect(idsOf(hook.result.current.products)).toEqual(["third"]);
  });

  it("answers false to everyone when the page is left", async () => {
    const { hook } = await mountWithReadInTheAir();

    let asked: ReturnType<typeof track> = { value: undefined };
    act(() => {
      asked = track(hook.result.current.refresh());
    });
    hook.unmount();
    await act(flush);

    expect(asked.value).toBe(false);
  });

  it("answers false when the copy of this device becomes ready while someone waits", async () => {
    const { hook } = await mountWithReadInTheAir();

    let asked: ReturnType<typeof track> = { value: undefined };
    const workspace = {
      runtime: {
        localDataChanged: vi.fn(),
        refreshCounts: vi.fn(async () => undefined),
      },
      stores: {
        outbox: { snapshot: vi.fn() },
        writer: { rows: vi.fn(async () => []) },
      },
    } as unknown as Workspace;
    act(() => {
      asked = track(hook.result.current.refresh());
      hook.rerender({ workspace });
    });
    await act(flush);

    expect(asked.value).toBe(false);
  });
});
