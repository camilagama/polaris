// @vitest-environment happy-dom
import type { LocalVariantReadModel } from "@polaris/contracts";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bootstrapLocalStore, pullLocalChanges } from "../offline/bootstrap";
import { FakeCatalogServer, FakeWriter } from "../offline/test-support";
import { listPriceSummary } from "./product-list-price";
import { useProductsData } from "./use-products-data";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/product-create", () => ({
  pendingProducts: () => Promise.resolve([]),
}));

type Workspace = NonNullable<Parameters<typeof useProductsData>[0]>;

const AT = "2026-10-14T12:00:00.000Z";
const PRODUCT = "0199c2d0-0000-7000-8000-000000000021";
const variant = (listPrice: string | null): LocalVariantReadModel => ({
  id: "0199c2d0-0000-7000-8000-000000000041",
  isDefault: true,
  listPrice,
  position: null,
  productId: PRODUCT,
  sku: null,
  values: [],
});

afterEach(cleanup);

describe("o preço salvo no servidor chega à linha pela cópia do aparelho", () => {
  it("a sincronização que o salvar dispara traz a variante, e a lista relida mostra o preço novo", async () => {
    const server = new FakeCatalogServer();
    server.products.set(PRODUCT, {
      archivedAt: null,
      categoryId: null,
      deletedAt: null,
      description: null,
      id: PRODUCT,
      name: "Camiseta",
      updatedAt: AT,
      version: 1,
    });
    const saved = variant(null);
    server.variants.set(saved.id, saved);
    const writer = new FakeWriter();
    await bootstrapLocalStore(server, writer);
    // the runtime gives the page a new workspace each time the local rows may have changed
    const workspace = () =>
      ({ runtime: {}, stores: { outbox: {}, writer } }) as unknown as Workspace;
    const { rerender, result } = renderHook(
      ({ current }) => useProductsData(current, "org", "active"),
      { initialProps: { current: workspace() } }
    );
    const price = () =>
      listPriceSummary(result.current.products[0]?.variants)?.replace(
        "\u00a0",
        " "
      );
    await waitFor(() => expect(price()).toBe("Sem preço"));

    const cursor = await server.getCursor();
    server.variants.set(saved.id, variant("59.90"));
    server.changes.push({ entityId: PRODUCT, entityType: "product", seq: 1 });
    await pullLocalChanges(server, writer, cursor);
    rerender({ current: workspace() });

    await waitFor(() => expect(price()).toBe("R$ 59,90"));
  });
});
