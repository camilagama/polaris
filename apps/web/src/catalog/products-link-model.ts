import type { ProductReadModel } from "@polaris/contracts";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import { isUuid } from "@polaris/domain/ids/uuid";
import { rpcErrorCode } from "../lib/rpc-error";
import { productErrorMessage } from "./product-errors";

/**
 * What `/products` opens by its address (the Início and the Venda link to it):
 * `?produto=<uuid>` the variants panel of that product (with `&variante=<uuid>` the field of that variant takes
 * the focus), `?novo=1` the form of a
 * new one, `?importar=1` the import of a spreadsheet (the checklist of the Início),
 * `?importar=entrada` the same dialog already on the entry of stock (the button of the Estoque),
 * `?arquivados=1` the list already on "Arquivados" (the warning of the plan's limit).
 * Anything else is the plain list, and no value of the address is ever written
 * on the screen.
 */
export type ProductsLink =
  | { kind: "none" }
  | { kind: "new" }
  | { kind: "import" }
  | { kind: "receipts" }
  | { kind: "archived" }
  | { kind: "product"; productId: string; variantId: string | null };

export function readProductsLink(search: string): ProductsLink {
  const params = new URLSearchParams(search);
  const product = params.get("produto");
  if (product !== null) {
    const productId = product.trim();
    if (!isUuid(productId)) {
      return { kind: "none" };
    }
    const variant = params.get("variante")?.trim() ?? "";
    return {
      kind: "product",
      productId: productId.toLowerCase(),
      variantId: isUuid(variant) ? variant.toLowerCase() : null,
    };
  }
  const importing = params.get("importar");
  if (importing === "1") {
    return { kind: "import" };
  }
  if (importing === "entrada") {
    return { kind: "receipts" };
  }
  if (params.get("novo") === "1") {
    return { kind: "new" };
  }
  return params.get("arquivados") === "1"
    ? { kind: "archived" }
    : { kind: "none" };
}

/** The address of the list on "Arquivados": "Ver arquivados" of the warning, for the new tab a click does not open. */
export const ARCHIVED_PRODUCTS_HREF = "/products?arquivados=1";

/** The address that opens the product on `/products`, on the variant when the row of the stock is one of a variant. */
export function productHref(productId: string, variantId?: string): string {
  const query = new URLSearchParams({ produto: productId });
  if (variantId !== undefined) {
    query.set("variante", variantId);
  }
  return `/products?${query.toString()}`;
}

/**
 * The same text for an ID that does not exist, for one that was removed and for
 * one of another store (the database hides that row): the screen never tells
 * them apart.
 */
export const PRODUCT_LINK_NOT_FOUND =
  "Produto não encontrado. Escolha um produto na lista.";

/** The read of the product of the address failed: said once, with its own "Tentar novamente", unless the list already says the server is out. */
const PRODUCT_LINK_READ_FAILED =
  "Não foi possível abrir o produto. Tente novamente.";

/** What the screen says when the product of the address could not be read, and whether trying again can help. */
export interface ProductLinkFailure {
  message: string;
  retryable: boolean;
}

const NAMED_REFUSALS: ReadonlySet<string> = new Set([
  "FORBIDDEN",
  "NOT_FOUND",
  "UNAUTHORIZED",
]);

/**
 * A refusal the server names (no session, no access or terms not accepted, product gone) keeps the explanation of the
 * list: a second try would only repeat it. Every other failure (no answer, a server that is out or at fault, any other
 * code) says the words of the link and can be tried again, so no sentence that asks
 * for another try is left without its button.
 */
export function productLinkFailure(cause: unknown): ProductLinkFailure {
  const code = rpcErrorCode(cause);
  if (code !== undefined && NAMED_REFUSALS.has(code)) {
    return { message: productErrorMessage(cause), retryable: false };
  }
  return { message: PRODUCT_LINK_READ_FAILED, retryable: true };
}

/** The product the address names among the ones the person can see; a removed one is not found. */
export function findLinkedProduct(
  products: readonly ProductReadModel[],
  productId: string
): ProductReadModel | null {
  return (
    products.find(
      (product) => product.id === productId && product.status !== "deleted"
    ) ?? null
  );
}

/** The most the server takes in a search. */
export const STOCK_QUERY_MAX = 100;

/**
 * The two links between the screens, each only for who can read what it leads to: the name of a row of the stock opens the
 * product (`catalog:read`), and "Ver estoque" of a product opens the stock (`inventory:read`).
 */
export function stockProductLinks(role: string): {
  toProduct: boolean;
  toStock: boolean;
} {
  return {
    toProduct: hasCapabilityForRole(role, "catalog:read"),
    toStock: hasCapabilityForRole(role, "inventory:read"),
  };
}

/**
 * `/inventory?busca=<nome>`: what "Ver estoque" of a product asks. The search box opens with the name, so the person
 * sees the filter and can clear it; `arquivados=1` is added for an archived product, which the list leaves out by
 * default. The name is cut to what the search takes.
 */
export function stockProductHref(
  productName: string,
  archived: boolean
): string {
  const query = new URLSearchParams({
    busca: productName.trim().slice(0, STOCK_QUERY_MAX),
  });
  if (archived) {
    query.set("arquivados", "1");
  }
  return `/inventory?${query.toString()}`;
}

/**
 * The entry of stock by spreadsheet lives in the import dialog of Produtos and sends `inventory.receiveStock`, so
 * the button of the Estoque is for who reads the catalog and adjusts the stock.
 */
export function canReceiveBySpreadsheet(role: string): boolean {
  return (
    hasCapabilityForRole(role, "catalog:read") &&
    hasCapabilityForRole(role, "inventory:adjust")
  );
}

/** "Ver estoque" of a product that exists: its link, or null when the role cannot read the stock. */
export function productStockHref(
  product: { name: string; status: string } | null,
  role: string
): string | null {
  return product && stockProductLinks(role).toStock
    ? stockProductHref(product.name, product.status === "archived")
    : null;
}
