import { describe, expect, it } from "vitest";
import {
  type PublicCatalogAction,
  publicCatalogErrorMessage,
} from "./public-catalog-errors";

const WRITES: readonly PublicCatalogAction[] = ["products", "switch"];

const VERSION_CONFLICT =
  "O perfil mudou em outro lugar. O que você digitou foi mantido; confira e salve de novo.";
const PROFILE_MISSING = "Salve o perfil público antes de ligar o catálogo.";

function conflict(reason: string) {
  return Object.assign(new Error("x"), {
    code: "CONFLICT",
    data: { reason },
    status: 409,
  });
}

describe("publicCatalogErrorMessage com 409 de versão e de perfil ausente nas escritas de produtos e de ligar", () => {
  it.each(WRITES)(
    "409 de versão em %s mantém a frase, com e sem releitura",
    (action) => {
      const error = conflict("public_catalog_version_conflict");
      expect(publicCatalogErrorMessage(error, action)).toBe(VERSION_CONFLICT);
      expect(publicCatalogErrorMessage(error, action, false)).toBe(
        VERSION_CONFLICT
      );
    }
  );

  it.each(WRITES)(
    "409 de perfil ausente em %s mantém a frase, com e sem releitura",
    (action) => {
      const error = conflict("public_catalog_profile_missing");
      expect(publicCatalogErrorMessage(error, action)).toBe(PROFILE_MISSING);
      expect(publicCatalogErrorMessage(error, action, false)).toBe(
        PROFILE_MISSING
      );
    }
  );
});
