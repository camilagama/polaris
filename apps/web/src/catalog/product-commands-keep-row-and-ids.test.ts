import type { ProductReadModel } from "@polaris/contracts";
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { create: vi.fn() } },
}));
vi.mock("../offline/product-create", () => ({
  createOfflineProduct: vi.fn(),
}));

import { toLocalProductRow } from "./local-products";
import {
  keepLocalRow,
  newProductIds,
  type Workspace,
} from "./product-commands";

const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const PRODUCT: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Camiseta",
  organizationId: "loja-a",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};

describe("the product the server just changed, kept on the device", () => {
  it("goes into the products collection as a local row", async () => {
    const upsert = vi.fn(() => Promise.resolve());
    const workspace = {
      stores: { writer: { upsert } },
    } as unknown as Workspace;

    await keepLocalRow(workspace, PRODUCT);

    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith("products", [
      toLocalProductRow(PRODUCT),
    ]);
  });
});

describe("the names of a new product", () => {
  it("are three different UUIDs v7, so a retry names the same command, product and variant", () => {
    const ids = newProductIds();
    expect(ids.commandId).toMatch(UUID_V7);
    expect(ids.productId).toMatch(UUID_V7);
    expect(ids.variantId).toMatch(UUID_V7);
    expect(new Set([ids.commandId, ids.productId, ids.variantId]).size).toBe(3);
  });
});
