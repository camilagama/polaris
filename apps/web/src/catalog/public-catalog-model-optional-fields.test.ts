import type { PublicCatalogProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { draftFromProfile } from "./public-catalog-model";

const withoutOptionals: PublicCatalogProfileReadModel = {
  description: null,
  instagram: null,
  publicName: "Loja da Ana",
  published: false,
  slug: "loja-da-ana",
  version: 1,
  whatsapp: null,
};

describe("draftFromProfile com um perfil sem os campos opcionais", () => {
  it("mostra descrição, Instagram e WhatsApp em branco", () => {
    expect(draftFromProfile(withoutOptionals)).toEqual({
      description: "",
      instagram: "",
      publicName: "Loja da Ana",
      slug: "loja-da-ana",
      whatsapp: "",
    });
  });
});
