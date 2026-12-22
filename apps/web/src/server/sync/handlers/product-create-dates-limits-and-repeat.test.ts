import { ProductIdConflictError } from "@polaris/domain/catalog/product";
import { describe, expect, it, vi } from "vitest";
import { InvalidSyncPayloadError } from "../push";
import { createProductCreateHandler } from "./product-create";

const productId = "0199c2d0-0000-7000-8000-0000000000b1";
const variantId = "0199c2d0-0000-7000-8000-0000000000b2";
const commandId = "0199c2d0-0000-7000-8000-0000000000a1";
const identity = {
  capability: "sync:push",
  organizationId: "org-1",
  role: "owner",
  userId: "user-1",
};
const minimal = { name: "Camiseta", productId, variantId };
const stock = { occurredOn: "2026-09-03", quantity: 5, unitCost: "12.5" };

describe("product.create handler: what is refused at parse", () => {
  it("refuses an opening date that is not text, even one that reads like a date", () => {
    const handler = createProductCreateHandler();
    expect(() =>
      handler.parse({
        ...minimal,
        initialStock: { ...stock, occurredOn: ["2026-09-03"] },
      })
    ).toThrow(InvalidSyncPayloadError);
  });

  it("refuses a unit cost past the ledger's limit as an invalid payload", () => {
    const handler = createProductCreateHandler();
    expect(() =>
      handler.parse({
        ...minimal,
        initialStock: { ...stock, unitCost: "9".repeat(30) },
      })
    ).toThrow(InvalidSyncPayloadError);
  });

  it("refuses a description past the limit as an invalid payload", () => {
    const handler = createProductCreateHandler();
    expect(() =>
      handler.parse({ ...minimal, description: "x".repeat(100_000) })
    ).toThrow(InvalidSyncPayloadError);
  });
});

describe("product.create handler: what reaches the stock and the answer", () => {
  it("records the opening stock on the date written in the command", async () => {
    const receiveStock = vi.fn(() => Promise.resolve({}));
    const handler = createProductCreateHandler({
      createProduct: vi.fn(() =>
        Promise.resolve({ id: productId, version: 1 })
      ) as never,
      receiveStock: receiveStock as never,
    });
    const payload = handler.parse({ ...minimal, initialStock: stock });
    await handler.execute({} as never, identity, payload, {
      baseVersion: null,
      commandId,
    });
    expect(receiveStock).toHaveBeenCalledWith(
      {},
      expect.anything(),
      expect.objectContaining({ occurredOn: "2026-09-03" })
    );
  });

  it("answers a creation already saved with the version the server has now", async () => {
    const handler = createProductCreateHandler({
      createProduct: vi.fn(() =>
        Promise.reject(new ProductIdConflictError())
      ) as never,
      readProductCreation: vi.fn(() =>
        Promise.resolve({
          opening: null,
          product: {
            categoryId: null,
            description: null,
            id: productId,
            name: "Camiseta",
            version: 3,
          },
          variant: { id: variantId, listPrice: null, sku: null },
        })
      ) as never,
    });
    await expect(
      handler.execute({} as never, identity, handler.parse(minimal), {
        baseVersion: null,
        commandId,
      })
    ).resolves.toEqual({
      initialQuantity: 0,
      productId,
      variantId,
      version: 3,
    });
  });
});
