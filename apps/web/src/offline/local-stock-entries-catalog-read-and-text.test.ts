import type {
  InventoryBalanceEntryReadModel,
  LocalInventoryReadModel,
  LocalProductReadModel,
  LocalVariantReadModel,
} from "@polaris/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalWriter } from "./bootstrap";
import {
  filterLocalStockEntries,
  localStockEntries,
  readLocalCatalog,
} from "./local-stock-entries";
import type { Outbox } from "./outbox/outbox";

const AT = "2026-10-14T12:00:00.000Z";
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const product = (n: number, name: string): LocalProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  deletedAt: null,
  description: null,
  id: uuid(n),
  name,
  updatedAt: AT,
  version: 1,
});

const variant = (
  n: number,
  productN: number,
  overrides: Partial<LocalVariantReadModel> = {}
): LocalVariantReadModel => ({
  id: uuid(n),
  isDefault: true,
  listPrice: "50.00",
  position: null,
  productId: uuid(productN),
  sku: null,
  values: [],
  ...overrides,
});

function entry(
  overrides: Partial<InventoryBalanceEntryReadModel>
): InventoryBalanceEntryReadModel {
  return {
    isDefaultVariant: true,
    listPrice: "50.00",
    movingAverageCost: null,
    productId: uuid(1),
    productName: "Camiseta",
    productStatus: "active",
    quantity: 1,
    sku: null,
    updatedAt: null,
    values: [],
    variantId: uuid(2),
    version: 1,
    ...overrides,
  };
}

describe("the default flag of a local entry", () => {
  it("follows the variant: default stays default, the others are not", () => {
    const entries = localStockEntries({
      commands: [],
      inventory: [],
      products: [product(1, "Camiseta")],
      variants: [
        variant(2, 1, { isDefault: true }),
        variant(3, 1, { isDefault: false }),
      ],
    });

    expect(entries.map((row) => [row.variantId, row.isDefaultVariant])).toEqual(
      [
        [uuid(2), true],
        [uuid(3), false],
      ]
    );
  });
});

describe("the order of the local entries", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("compares product names in Brazilian Portuguese, whatever the device language", () => {
    const compare = vi.spyOn(String.prototype, "localeCompare");

    localStockEntries({
      commands: [],
      inventory: [],
      products: [product(1, "Boné"), product(2, "Camiseta")],
      variants: [variant(3, 1), variant(4, 2)],
    });

    const byName = compare.mock.calls.filter(([other]) =>
      ["Boné", "Camiseta"].includes(other)
    );
    expect(byName.length).toBeGreaterThan(0);
    expect(byName.every(([, locale]) => locale === "pt-BR")).toBe(true);
  });
});

describe("the text search over local entries", () => {
  it("does not match a word against a missing SKU", () => {
    const rows = [
      entry({ sku: null }),
      entry({ sku: "X-1", variantId: uuid(3) }),
    ];

    const found = filterLocalStockEntries(rows, {
      productStatus: "all",
      query: "x",
    });

    expect(found.entries.map((row) => row.variantId)).toEqual([uuid(3)]);
  });

  it("matches each word inside one field, never across the name and the option value", () => {
    const rows = [
      entry({
        productName: "Camiseta",
        values: [
          { optionName: "Cor", optionValueName: "Azul" },
        ] as unknown as InventoryBalanceEntryReadModel["values"],
      }),
    ];

    expect(
      filterLocalStockEntries(rows, {
        productStatus: "all",
        query: "camiseta azul",
      }).entries
    ).toHaveLength(1);
    expect(
      filterLocalStockEntries(rows, {
        productStatus: "all",
        query: "camisetaazul",
      }).entries
    ).toEqual([]);
  });
});

describe("reading the catalog from the device", () => {
  it("hands each collection and the queue to its own field", async () => {
    const products = [product(1, "Camiseta")];
    const variants = [variant(2, 1)];
    const inventory: LocalInventoryReadModel[] = [
      {
        productId: uuid(1),
        quantity: 4,
        updatedAt: AT,
        variantId: uuid(2),
        version: 3,
      },
    ];
    const commands = [{ commandId: "c-1" }];
    const writer = {
      rows: vi.fn((collection: string) =>
        Promise.resolve(
          { inventory, products, variants }[
            collection as "inventory" | "products" | "variants"
          ]
        )
      ),
    } as unknown as LocalWriter;
    const outbox = {
      snapshot: () => Promise.resolve({ commands }),
    } as unknown as Outbox;

    const rows = await readLocalCatalog(writer, outbox);

    expect(rows.products).toBe(products);
    expect(rows.variants).toBe(variants);
    expect(rows.inventory).toBe(inventory);
    expect(rows.commands).toBe(commands);
  });
});
