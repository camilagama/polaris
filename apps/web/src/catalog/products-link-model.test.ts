import type { ProductReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  ARCHIVED_PRODUCTS_HREF,
  canReceiveBySpreadsheet,
  findLinkedProduct,
  PRODUCT_LINK_NOT_FOUND,
  productHref,
  productLinkFailure,
  readProductsLink,
} from "./products-link-model";

const ID = "0199c2d0-0000-7000-8000-000000000021";

const product = (
  overrides: Partial<ProductReadModel> = {}
): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: ID,
  name: "Camiseta",
  organizationId: "org",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
  ...overrides,
});

describe("readProductsLink", () => {
  it("reads a product id, in lowercase", () => {
    expect(readProductsLink(`?produto=${ID}`)).toEqual({
      kind: "product",
      productId: ID,
      variantId: null,
    });
    expect(readProductsLink(`?produto=${ID.toUpperCase()}`)).toEqual({
      kind: "product",
      productId: ID,
      variantId: null,
    });
  });

  it("reads the new-product address only as novo=1", () => {
    expect(readProductsLink("?novo=1")).toEqual({ kind: "new" });
    for (const search of [
      "?novo=",
      "?novo=0",
      "?novo=true",
      "?novo=11",
      "?novo",
    ]) {
      expect(readProductsLink(search)).toEqual({ kind: "none" });
    }
  });

  it("reads the archived address only as arquivados=1, and never shows its value", () => {
    expect(readProductsLink("?arquivados=1")).toEqual({ kind: "archived" });
    for (const search of [
      "?arquivados=",
      "?arquivados=0",
      "?arquivados=sim",
      "?arquivados",
      "?arquivados=11",
      "",
    ]) {
      expect(readProductsLink(search)).toEqual({ kind: "none" });
    }
    expect(readProductsLink("?arquivados=1&novo=1")).toEqual({ kind: "new" });
    expect(ARCHIVED_PRODUCTS_HREF).toBe("/products?arquivados=1");
  });

  it("reads the import address only as importar=1, and never as another value", () => {
    expect(readProductsLink("?importar=1")).toEqual({ kind: "import" });
    for (const search of ["?importar=", "?importar=0", "?importar=sim"]) {
      expect(readProductsLink(search)).toEqual({ kind: "none" });
    }
  });

  it("opens the plain list for an invalid id, and does not fall back to the form", () => {
    for (const search of [
      "",
      "?produto=",
      "?produto=abc",
      "?produto=<script>alert(1)</script>",
      `?produto=${ID}x`,
      "?produto=00000000-0000-0000-0000-000000000000",
      "?produto=abc&novo=1",
    ]) {
      expect(readProductsLink(search)).toEqual({ kind: "none" });
    }
  });

  it("lets the product win over the new form", () => {
    expect(readProductsLink(`?novo=1&produto=${ID}`)).toEqual({
      kind: "product",
      productId: ID,
      variantId: null,
    });
  });
});

describe("the variant of the address", () => {
  const VARIANT = "0199c2d0-0000-7000-8000-0000000000a1";

  it("is read in lowercase beside the product, and is only a variant when it is an id", () => {
    expect(
      readProductsLink(`?produto=${ID}&variante=${VARIANT.toUpperCase()}`)
    ).toEqual({ kind: "product", productId: ID, variantId: VARIANT });
    for (const variante of ["", "x", "<script>", `${VARIANT}0`]) {
      expect(readProductsLink(`?produto=${ID}&variante=${variante}`)).toEqual({
        kind: "product",
        productId: ID,
        variantId: null,
      });
    }
  });

  it("alone opens nothing", () => {
    expect(readProductsLink(`?variante=${VARIANT}`)).toEqual({ kind: "none" });
  });

  it("is written by productHref only when the row is one of a variant", () => {
    expect(productHref(ID)).toBe(`/products?produto=${ID}`);
    expect(productHref(ID, VARIANT)).toBe(
      `/products?produto=${ID}&variante=${VARIANT}`
    );
  });
});

describe("findLinkedProduct", () => {
  it("finds an active and an archived product", () => {
    expect(findLinkedProduct([product()], ID)?.id).toBe(ID);
    expect(
      findLinkedProduct([product({ status: "archived" })], ID)?.status
    ).toBe("archived");
  });

  it("does not find a removed product, an id the store does not have or the id of another store", () => {
    // another store's row never comes in the list (the database hides it), so it is simply absent
    const others = [product({ id: "0199c2d0-0000-7000-8000-000000000022" })];
    expect(findLinkedProduct([product({ status: "deleted" })], ID)).toBeNull();
    expect(findLinkedProduct(others, ID)).toBeNull();
    expect(findLinkedProduct([], ID)).toBeNull();
  });

  it("says the same words for every case that is not found", () => {
    expect(PRODUCT_LINK_NOT_FOUND).toBe(
      "Produto não encontrado. Escolha um produto na lista."
    );
  });
});

describe("productLinkFailure", () => {
  const READ_FAILED = "Não foi possível abrir o produto. Tente novamente.";

  it.each([
    ["no answer", new TypeError("fetch failed")],
    ["SERVICE_UNAVAILABLE", { code: "SERVICE_UNAVAILABLE" }],
    ["BAD_REQUEST", { code: "BAD_REQUEST" }],
    ["CONFLICT", { code: "CONFLICT" }],
    ["INTERNAL_SERVER_ERROR", { code: "INTERNAL_SERVER_ERROR" }],
    ["TOO_MANY_REQUESTS", { code: "TOO_MANY_REQUESTS" }],
    ["an unknown code", { code: "SOMETHING_NEW" }],
  ])(
    "lets a failed read of the product be tried again for %s",
    (_name, cause) => {
      expect(productLinkFailure(cause)).toEqual({
        message: READ_FAILED,
        retryable: true,
      });
    }
  );

  it.each([
    [
      "UNAUTHORIZED",
      { code: "UNAUTHORIZED" },
      "Não foi possível carregar os produtos.",
    ],
    [
      "FORBIDDEN",
      { code: "FORBIDDEN" },
      "Sua conta não tem acesso a esta loja ou a esta ação.",
    ],
    [
      "terms not accepted",
      { code: "FORBIDDEN", data: { reason: "legal_acceptance_required" } },
      "Não foi possível carregar os produtos: falta aceitar os Termos de Uso e a Política de Privacidade.",
    ],
    [
      "NOT_FOUND",
      { code: "NOT_FOUND" },
      "O produto não existe mais nesta loja.",
    ],
  ])(
    "keeps the explanation of the list, with no retry, for %s",
    (_name, cause, message) => {
      expect(productLinkFailure(cause)).toEqual({ message, retryable: false });
    }
  );

  it.each([
    "BAD_REQUEST",
    "CONFLICT",
    "FORBIDDEN",
    "INTERNAL_SERVER_ERROR",
    "NOT_FOUND",
    "SERVICE_UNAVAILABLE",
    "UNAUTHORIZED",
    "SOMETHING_NEW",
  ])("never asks for another try without the button for %s", (code) => {
    const failure = productLinkFailure({ code });
    expect(
      failure.retryable || !failure.message.endsWith("Tente novamente.")
    ).toBe(true);
  });
});

describe("o endereço da entrada por planilha", () => {
  it("lê importar=entrada só com o valor exato, e importar=1 segue sendo o cadastro", () => {
    expect(readProductsLink("?importar=entrada")).toEqual({ kind: "receipts" });
    expect(readProductsLink("?importar=1")).toEqual({ kind: "import" });
    for (const search of [
      "?importar=Entrada",
      "?importar=ENTRADA",
      "?importar=entradas",
      "?importar=entrad",
      "?importar=entrada%20",
      "?importar=entrada,1",
      "?importar=1&importar=entrada",
    ]) {
      expect(readProductsLink(search)).not.toEqual({ kind: "receipts" });
    }
    expect(readProductsLink("?importar=entradas")).toEqual({ kind: "none" });
  });

  it("deixa o produto e o formulário novo à frente do importar", () => {
    expect(readProductsLink(`?produto=${ID}&importar=entrada`)).toMatchObject({
      kind: "product",
    });
    expect(readProductsLink("?importar=entrada&novo=1")).toEqual({
      kind: "receipts",
    });
  });

  it("dá o botão do Estoque a quem lê o catálogo e ajusta o estoque", () => {
    expect(canReceiveBySpreadsheet("owner")).toBe(true);
    expect(canReceiveBySpreadsheet("staff")).toBe(false);
    expect(canReceiveBySpreadsheet("")).toBe(false);
  });
});
