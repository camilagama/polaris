import { describe, expect, it, vi } from "vitest";

const createOfflineProduct = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({ orpcClient: { product: {} } }));
vi.mock("../offline/product-create", () => ({ createOfflineProduct }));

import { createProduct } from "./product-commands";

const INPUT = {
  categoryId: null,
  description: null,
  initialStock: null,
  listPrice: null,
  name: "  Camiseta  ",
};
const IDS = { commandId: "c1", productId: "p1", variantId: "v1" };
const NAMES = { ids: IDS, today: "2026-10-30" };

function workspaceOf(
  context: () => { organizationId: string } | null,
  online: boolean
) {
  return {
    online,
    runtime: {
      context: () => {
        const stores = context();
        return stores && { deviceId: "d1", lease: "lease", ...stores };
      },
      syncNow: () => new Promise(() => undefined),
    },
  } as unknown as Parameters<typeof createProduct>[0];
}

describe("registering a product on the device when the runtime is not the right one", () => {
  it.each([
    ["is not ready", () => null],
    ["belongs to another store", () => ({ organizationId: "loja-b" })],
  ])(
    "queues nothing and says so when the runtime %s",
    async (_label, context) => {
      createOfflineProduct.mockReset();

      await expect(
        createProduct(workspaceOf(context, false), "loja-a", INPUT, NAMES)
      ).rejects.toThrow("offline_runtime_unavailable");
      expect(createOfflineProduct).not.toHaveBeenCalled();
    }
  );
});

describe("the sentence about a product kept on the device", () => {
  it("names the product without the spaces typed around it", async () => {
    createOfflineProduct.mockReset();
    createOfflineProduct.mockResolvedValue({
      command: { commandId: "c1" },
      rows: { product: { id: "p1" } },
    });

    const text = await createProduct(
      workspaceOf(() => ({ organizationId: "loja-a" }), false),
      "loja-a",
      INPUT,
      NAMES
    );

    expect(text).toBe(
      "Produto “Camiseta” salvo neste aparelho. Ele será enviado quando a conexão voltar."
    );
  });
});

describe("the sentence about a product kept while the connection is up", () => {
  it("names the product without the spaces typed around it", async () => {
    createOfflineProduct.mockReset();
    createOfflineProduct.mockResolvedValue({
      command: { commandId: "c1" },
      rows: { product: { id: "p1" } },
    });

    const text = await createProduct(
      workspaceOf(() => ({ organizationId: "loja-a" }), true),
      "loja-a",
      INPUT,
      NAMES
    );

    expect(text).toBe("Produto “Camiseta” guardado. Enviando…");
  });
});
