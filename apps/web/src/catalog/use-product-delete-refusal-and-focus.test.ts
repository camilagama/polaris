// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deleteCall = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const listBalances = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances },
    product: { delete: deleteCall, getVariants },
  },
}));
vi.mock("./product-commands", () => ({
  keepLocalRow: () => Promise.resolve(),
}));

import { useProductDelete } from "./use-product-delete";

const product = (n: number, changes: Partial<ProductReadModel> = {}) =>
  ({
    archivedAt: "2026-10-14T12:00:00.000Z",
    categoryId: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    description: null,
    id: `0199c2d0-0000-7000-8000-0000000000${20 + n}`,
    name: `Produto ${n}`,
    organizationId: "org",
    status: "archived",
    updatedAt: "2026-10-14T12:00:00.000Z",
    version: 3,
    ...changes,
  }) satisfies ProductReadModel;

const STOCK_REFUSAL = {
  code: "CONFLICT",
  data: { reason: "product_stock_not_empty" },
};

function mount(
  products: ProductReadModel[],
  options: { isLoading?: boolean } = {}
) {
  return renderHook(
    (props: { isLoading: boolean; products: ProductReadModel[] }) =>
      useProductDelete({
        isLoading: props.isLoading,
        onDeleted: () => undefined,
        onStart: () => undefined,
        organizationId: "org",
        products: props.products,
        refresh: () => undefined,
        workspace: null,
      }),
    { initialProps: { isLoading: options.isLoading ?? false, products } }
  );
}

async function confirmDelete(
  hook: ReturnType<typeof mount>,
  asked: ProductReadModel,
  all: ProductReadModel[]
) {
  act(() => {
    hook.result.current.ask(asked, all);
  });
  await act(async () => {
    await hook.result.current.confirm();
  });
}

beforeEach(() => {
  deleteCall.mockReset();
  getVariants.mockReset();
  listBalances.mockReset();
  document.body.innerHTML = "";
});

afterEach(() => {
  cleanup();
});

describe("the refusal of a product that still has stock", () => {
  const two = [product(1), product(2)];

  it("says how many units are in stock, added over the variants", async () => {
    deleteCall.mockRejectedValue(STOCK_REFUSAL);
    getVariants.mockResolvedValue({ variants: [{ id: "v1" }, { id: "v2" }] });
    listBalances.mockResolvedValue({
      entries: [{ quantity: 3 }, { quantity: 4 }],
    });
    const hook = mount(two);

    await confirmDelete(hook, product(1), two);

    expect(hook.result.current.refusal?.text).toContain(
      "ainda tem 7 em estoque"
    );
  });

  it.each([
    [
      "the product has no variant to read",
      { variants: [] },
      { entries: [{ quantity: 5 }] },
    ],
    [
      "every balance is zero",
      { variants: [{ id: "v1" }] },
      { entries: [{ quantity: 0 }] },
    ],
  ])("does not give a number when %s", async (_label, variants, balances) => {
    deleteCall.mockRejectedValue(STOCK_REFUSAL);
    getVariants.mockResolvedValue(variants);
    listBalances.mockResolvedValue(balances);
    const hook = mount(two);

    await confirmDelete(hook, product(1), two);

    expect(hook.result.current.refusal?.text).toContain("ainda tem estoque.");
  });

  it("does not read the balance for another refusal", async () => {
    deleteCall.mockRejectedValue({
      code: "CONFLICT",
      data: { reason: "product_version_conflict" },
    });
    const hook = mount(two);

    await confirmDelete(hook, product(1), two);

    expect(getVariants).not.toHaveBeenCalled();
  });
});

describe("asking again after a refusal", () => {
  it("sends the call again and leaves the button free", async () => {
    deleteCall.mockRejectedValue({
      code: "CONFLICT",
      data: { reason: "product_version_conflict" },
    });
    const hook = mount([product(1)]);
    await confirmDelete(hook, product(1), [product(1)]);

    await act(async () => {
      await hook.result.current.confirm();
    });

    expect(deleteCall).toHaveBeenCalledTimes(2);
    expect(hook.result.current.pending).toBe(false);
  });
});

describe("where the focus goes when the dialog closes", () => {
  function menusOf(products: ProductReadModel[]) {
    for (const item of products) {
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div data-product-id="${item.id}"><button aria-label="Mais ações para ${item.name}" type="button">Mais</button></div>`
      );
    }
  }

  it("is the menu of the product before, when the one deleted was the last", async () => {
    const all = [product(1), product(2)];
    menusOf(all);
    deleteCall.mockResolvedValue({ product: all[1] });
    const hook = mount(all);

    await confirmDelete(hook, all[1] as ProductReadModel, all);

    expect(hook.result.current.finalFocus()).toBe(
      document.querySelector(`[data-product-id="${all[0]?.id}"] button`)
    );
  });

  it("is the menu of the product after, when the one deleted has none before", async () => {
    const all = [product(1), product(2), product(3)];
    menusOf(all);
    deleteCall.mockResolvedValue({ product: all[0] });
    const hook = mount(all);

    await confirmDelete(hook, all[0] as ProductReadModel, all);

    expect(hook.result.current.finalFocus()).toBe(
      document.querySelector(`[data-product-id="${all[1]?.id}"] button`)
    );
  });

  it("is the menu of the product itself when the person cancels the question", () => {
    const all = [product(1), product(2)];
    menusOf(all);
    const hook = mount(all);
    act(() => {
      hook.result.current.ask(all[0] as ProductReadModel, all);
    });

    act(() => {
      hook.result.current.cancel();
    });

    expect(hook.result.current.target).toBeNull();
    expect(hook.result.current.finalFocus()).toBe(
      document.querySelector(`[data-product-id="${all[0]?.id}"] button`)
    );
  });

  it("is the selected status tab when the one deleted had no neighbour", async () => {
    const all = [product(1)];
    menusOf(all);
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div aria-label="Estado dos produtos"><button role="tab" aria-selected="true" type="button">Arquivados</button></div>'
    );
    deleteCall.mockResolvedValue({ product: all[0] });
    const hook = mount(all);

    await confirmDelete(hook, all[0] as ProductReadModel, all);

    expect(hook.result.current.finalFocus()).toBe(
      document.querySelector('[role="tab"][aria-selected="true"]')
    );
  });

  it("is the selected status tab when the neighbour's menu is no longer on the page", async () => {
    const all = [product(1), product(2)];
    menusOf([all[0] as ProductReadModel]);
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div aria-label="Estado dos produtos"><button role="tab" aria-selected="true" type="button">Arquivados</button></div>'
    );
    deleteCall.mockResolvedValue({ product: all[0] });
    const hook = mount(all);

    await confirmDelete(hook, all[0] as ProductReadModel, all);

    expect(hook.result.current.finalFocus()).toBe(
      document.querySelector('[role="tab"][aria-selected="true"]')
    );
  });

  it("is true when nothing was asked and there is nothing to focus", () => {
    expect(mount([product(1)]).result.current.finalFocus()).toBe(true);
  });
});

describe("the product asked about, while the list changes under the dialog", () => {
  const asked = product(1);

  it.each([
    ["a newer version", product(1, { version: 4 })],
    ["another name", product(1, { name: "Produto 1 B" })],
  ])("follows the list when it shows %s", (_label, listed) => {
    const hook = mount([asked, product(2)]);
    act(() => {
      hook.result.current.ask(asked, [asked, product(2)]);
    });

    hook.rerender({ isLoading: false, products: [listed, product(2)] });

    expect(hook.result.current.target).toEqual(listed);
  });

  it("keeps the product while the list is being read again, even if it is not in it yet", () => {
    const hook = mount([asked, product(2)]);
    act(() => {
      hook.result.current.ask(asked, [asked, product(2)]);
    });

    hook.rerender({ isLoading: true, products: [product(2)] });

    expect(hook.result.current.target).toEqual(asked);
  });
});
