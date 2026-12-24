import type {
  CategoryReadModel,
  LocalCategoryReadModel,
  LocalProductReadModel,
  LocalVariantReadModel,
  ProductListVariantReadModel,
  ProductReadModel,
} from "@polaris/contracts";

/**
 * The products screen reading this device's collections (plan PR64): the local
 * rows rebuilt into the shape the screen already renders, and the server's
 * product written back as a local row after an online change.
 */
function lifecycle(row: {
  archivedAt: string | null;
  deletedAt: string | null;
}): "active" | "archived" | "deleted" {
  if (row.deletedAt !== null) {
    return "deleted";
  }
  return row.archivedAt === null ? "active" : "archived";
}

export function toProductReadModel(
  row: LocalProductReadModel,
  organizationId: string
): ProductReadModel {
  return {
    archivedAt: row.archivedAt,
    categoryId: row.categoryId,
    // The device does not keep the creation date; the last change stands in for it.
    createdAt: row.updatedAt,
    deletedAt: row.deletedAt,
    description: row.description,
    id: row.id,
    name: row.name,
    organizationId,
    status: lifecycle(row),
    updatedAt: row.updatedAt,
    version: row.version,
    ...(row.coverAssetId === undefined
      ? {}
      : { coverAssetId: row.coverAssetId }),
  };
}

export function toLocalProductRow(
  product: ProductReadModel
): LocalProductReadModel {
  return {
    archivedAt: product.archivedAt,
    categoryId: product.categoryId,
    deletedAt: product.deletedAt,
    description: product.description,
    id: product.id,
    name: product.name,
    updatedAt: product.updatedAt,
    version: product.version,
    ...(product.coverAssetId === undefined
      ? {}
      : { coverAssetId: product.coverAssetId }),
  };
}

function toCategoryReadModel(
  row: LocalCategoryReadModel,
  organizationId: string
): CategoryReadModel {
  return {
    archivedAt: row.archivedAt,
    createdAt: row.updatedAt,
    deletedAt: row.deletedAt,
    id: row.id,
    name: row.name,
    organizationId,
    status: lifecycle(row),
    updatedAt: row.updatedAt,
  };
}

function variantsByProduct(
  rows: LocalVariantReadModel[]
): Map<string, ProductListVariantReadModel[]> {
  const byProduct = new Map<string, ProductListVariantReadModel[]>();
  for (const row of rows) {
    const variants = byProduct.get(row.productId) ?? [];
    variants.push({
      listPrice: row.listPrice,
      sku: row.sku,
      values: row.values.map((value) => value.optionValueName),
    });
    byProduct.set(row.productId, variants);
  }
  return byProduct;
}

/**
 * The products of one state, by name (then ID); deleted ones never show. A product whose variants are not on this
 * device comes without `variants`: its price was not read, which is not the same as having none.
 */
export function listLocalProducts(
  rows: LocalProductReadModel[],
  organizationId: string,
  status: "active" | "archived",
  variantRows: LocalVariantReadModel[] = []
): ProductReadModel[] {
  const variants = variantsByProduct(variantRows);
  return rows
    .map((row) => {
      const product = toProductReadModel(row, organizationId);
      const own = variants.get(row.id);
      return own ? { ...product, variants: own } : product;
    })
    .filter((product) => product.status === status)
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id)
    );
}

/** Every category (the form hides the inactive ones, the list names them all). */
export function listLocalCategories(
  rows: LocalCategoryReadModel[],
  organizationId: string
): CategoryReadModel[] {
  return rows
    .map((row) => toCategoryReadModel(row, organizationId))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id)
    );
}
