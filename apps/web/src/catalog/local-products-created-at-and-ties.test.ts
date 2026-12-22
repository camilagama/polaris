import type {
  LocalCategoryReadModel,
  LocalProductReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  listLocalCategories,
  listLocalProducts,
  toProductReadModel,
} from "./local-products";

const ORG = "org-1";
const UPDATED = "2026-10-14T12:00:00.000Z";
const ARCHIVED = "2026-10-15T09:00:00.000Z";
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const product = (
  n: number,
  overrides: Partial<LocalProductReadModel> = {}
): LocalProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  deletedAt: null,
  description: null,
  id: uuid(n),
  name: "Camiseta",
  updatedAt: UPDATED,
  version: 1,
  ...overrides,
});

const category = (
  n: number,
  overrides: Partial<LocalCategoryReadModel> = {}
): LocalCategoryReadModel => ({
  archivedAt: null,
  deletedAt: null,
  id: uuid(100 + n),
  name: "Roupas",
  updatedAt: UPDATED,
  ...overrides,
});

describe("local rows read as the screen's shape", () => {
  it("dates a product's creation by its last change, not by its archiving", () => {
    const model = toProductReadModel(product(1, { archivedAt: ARCHIVED }), ORG);
    expect(model.createdAt).toBe(UPDATED);
    expect(toProductReadModel(product(1), ORG).createdAt).toBe(UPDATED);
  });

  it("dates a category's creation by its last change, not by its archiving", () => {
    const [archived, active] = listLocalCategories(
      [category(1, { archivedAt: ARCHIVED }), category(2)],
      ORG
    );
    expect(archived?.createdAt).toBe(UPDATED);
    expect(active?.createdAt).toBe(UPDATED);
  });
});

describe("rows with the same name", () => {
  it("list products by ID, whatever order the device returned them in", () => {
    const rows = [product(3), product(1), product(2)];
    expect(
      listLocalProducts(rows, ORG, "active").map((item) => item.id)
    ).toEqual([uuid(1), uuid(2), uuid(3)]);
  });

  it("list categories by ID, whatever order the device returned them in", () => {
    const rows = [category(3), category(1), category(2)];
    expect(listLocalCategories(rows, ORG).map((item) => item.id)).toEqual([
      uuid(101),
      uuid(102),
      uuid(103),
    ]);
  });
});
