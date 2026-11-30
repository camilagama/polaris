import type { PublicCatalogProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { draftFromProfile, hasProfileChanges } from "./public-catalog-model";

const profile: PublicCatalogProfileReadModel = {
  description: "Roupas feitas à mão",
  instagram: "loja.ana",
  publicName: "Loja da Ana",
  published: true,
  slug: "loja-da-ana",
  version: 4,
  whatsapp: "5511912345678",
};

describe("hasProfileChanges: a descrição sozinha", () => {
  const saved = draftFromProfile(profile);

  it("conta como alteração quando só ela muda", () => {
    expect(
      hasProfileChanges({ ...saved, description: "Outra descrição" }, profile)
    ).toBe(true);
  });

  it("não conta quando só ganha espaços nas pontas", () => {
    expect(
      hasProfileChanges(
        { ...saved, description: "  Roupas feitas à mão  " },
        profile
      )
    ).toBe(false);
  });

  it("conta quando é apagada", () => {
    expect(hasProfileChanges({ ...saved, description: "" }, profile)).toBe(
      true
    );
  });
});
