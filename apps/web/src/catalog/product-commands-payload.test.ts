import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.hoisted(() => vi.fn());
const createOfflineProduct = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({ orpcClient: { product: { create } } }));
vi.mock("../offline/product-create", () => ({ createOfflineProduct }));

import { createProduct } from "./product-commands";

const ORGANIZATION = "loja-a";
const IDS = { commandId: "cmd-1", productId: "prod-1", variantId: "var-1" };
const NAMES = { ids: IDS, today: "2026-10-30" };

const FULL = {
  categoryId: "cat-1",
  description: "Algodão, tamanho M",
  initialStock: { quantity: 12, unitCost: "15.50" },
  listPrice: "39.90",
  name: "  Camiseta  ",
};

const PLAIN = {
  categoryId: null,
  description: null,
  initialStock: null,
  listPrice: null,
  name: "Camiseta",
};

const STORES = {
  deviceId: "aparelho-1",
  lease: { id: "lease-1" },
  organizationId: ORGANIZATION,
  outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
  writer: { keys: () => Promise.resolve([]) },
};

function workspace(online: boolean) {
  return {
    online,
    runtime: {
      context: () => STORES,
      syncNow: () => Promise.resolve(),
    },
  } as unknown as Parameters<typeof createProduct>[0];
}

describe("what registering a product sends", () => {
  beforeEach(() => {
    create.mockReset();
    createOfflineProduct.mockReset();
    createOfflineProduct.mockResolvedValue({
      command: { commandId: "cmd-1" },
      rows: { product: { id: "prod-1" } },
    });
  });

  it("sends the server the product, its names and the opening stock as typed", async () => {
    create.mockResolvedValue({ id: "prod-1", name: "Camiseta" });
    await createProduct(null, ORGANIZATION, FULL, NAMES);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      categoryId: "cat-1",
      description: "Algodão, tamanho M",
      initialStock: { commandId: "cmd-1", quantity: 12, unitCost: "15.50" },
      listPrice: "39.90",
      name: "  Camiseta  ",
      organizationId: ORGANIZATION,
      productId: "prod-1",
      variantId: "var-1",
    });
  });

  it("sends no opening stock when the person typed none", async () => {
    create.mockResolvedValue({ id: "prod-1", name: "Camiseta" });
    await createProduct(null, ORGANIZATION, PLAIN, NAMES);
    expect(create).toHaveBeenCalledWith({
      categoryId: null,
      description: null,
      initialStock: null,
      listPrice: null,
      name: "Camiseta",
      organizationId: ORGANIZATION,
      productId: "prod-1",
      variantId: "var-1",
    });
  });

  it("tells the shopkeeper the product was registered, with the units it opened with", async () => {
    create.mockResolvedValue({ id: "prod-1", name: "Camiseta" });
    await expect(createProduct(null, ORGANIZATION, FULL, NAMES)).resolves.toBe(
      "Produto “Camiseta” cadastrado com 12 unidades."
    );
    await expect(createProduct(null, ORGANIZATION, PLAIN, NAMES)).resolves.toBe(
      "Produto “Camiseta” cadastrado."
    );
  });

  it.each([
    ["with a connection", true],
    ["without a connection", false],
  ])(
    "queues on the device what was typed, dated today, %s",
    async (_label, online) => {
      await createProduct(workspace(online), ORGANIZATION, FULL, NAMES);
      expect(createOfflineProduct).toHaveBeenCalledTimes(1);
      expect(createOfflineProduct).toHaveBeenCalledWith({
        deviceId: "aparelho-1",
        input: {
          categoryId: "cat-1",
          description: "Algodão, tamanho M",
          initialStock: {
            occurredOn: "2026-10-30",
            quantity: 12,
            unitCost: "15.50",
          },
          listPrice: "39.90",
          name: "  Camiseta  ",
        },
        lease: STORES.lease,
        organizationId: ORGANIZATION,
        outbox: STORES.outbox,
        writer: STORES.writer,
      });
      expect(create).not.toHaveBeenCalled();
    }
  );

  it("queues no opening stock when the person typed none", async () => {
    await createProduct(workspace(false), ORGANIZATION, PLAIN, NAMES);
    expect(createOfflineProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        input: {
          categoryId: null,
          description: null,
          initialStock: null,
          listPrice: null,
          name: "Camiseta",
        },
      })
    );
  });

  it("names the product without the spaces around it in the notice", async () => {
    await expect(
      createProduct(workspace(false), ORGANIZATION, FULL, NAMES)
    ).resolves.toBe(
      "Produto “Camiseta” salvo neste aparelho com 12 unidades. Ele será enviado quando a conexão voltar."
    );
    await expect(
      createProduct(workspace(true), ORGANIZATION, FULL, NAMES)
    ).resolves.toBe("Produto “Camiseta” guardado com 12 unidades. Enviando…");
  });
});
