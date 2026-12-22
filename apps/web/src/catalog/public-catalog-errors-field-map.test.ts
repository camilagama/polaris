import { describe, expect, it } from "vitest";
import { CHANGE_FAILED_TEXT } from "../lib/rpc-error";
import {
  isProductUnavailableRefusal,
  type ProfileField,
  profileFieldError,
  publicCatalogErrorMessage,
} from "./public-catalog-errors";

function refusal(code: string, reason: string) {
  return Object.assign(new Error("x"), { code, data: { reason } });
}

const FIELD_BY_REASON: ReadonlyArray<readonly [string, string, ProfileField]> =
  [
    ["BAD_REQUEST", "invalid_description", "description"],
    ["BAD_REQUEST", "invalid_instagram", "instagram"],
    ["BAD_REQUEST", "invalid_name", "publicName"],
    ["BAD_REQUEST", "invalid_slug", "slug"],
    ["BAD_REQUEST", "invalid_whatsapp", "whatsapp"],
    ["BAD_REQUEST", "reserved_slug", "slug"],
    ["CONFLICT", "public_catalog_slug_taken", "slug"],
  ];

describe("profileFieldError põe cada recusa sob o campo certo", () => {
  it.each(FIELD_BY_REASON)(
    "%s %s vai para o campo %s",
    (code, reason, field) => {
      expect(profileFieldError(refusal(code, reason))?.field).toBe(field);
    }
  );
});

describe("isProductUnavailableRefusal", () => {
  it("é verdadeira para o conflito de produto indisponível", () => {
    expect(
      isProductUnavailableRefusal(
        refusal("CONFLICT", "public_catalog_product_unavailable")
      )
    ).toBe(true);
  });

  it("é falsa para o mesmo motivo com outro código", () => {
    expect(
      isProductUnavailableRefusal(
        refusal("BAD_REQUEST", "public_catalog_product_unavailable")
      )
    ).toBe(false);
  });

  it("é falsa para outro motivo de conflito", () => {
    expect(
      isProductUnavailableRefusal(
        refusal("CONFLICT", "public_catalog_version_conflict")
      )
    ).toBe(false);
  });
});

describe("publicCatalogErrorMessage só usa a frase de conflito quando o código é CONFLICT", () => {
  it("um motivo de conflito com outro código cai na frase padrão da escrita", () => {
    const conflicting = publicCatalogErrorMessage(
      refusal("CONFLICT", "public_catalog_slug_taken"),
      "switch"
    );
    const other = publicCatalogErrorMessage(
      refusal("NOT_FOUND", "public_catalog_slug_taken"),
      "switch"
    );

    expect(conflicting).toContain("já está em uso");
    expect(other).toBe(CHANGE_FAILED_TEXT);
  });
});
