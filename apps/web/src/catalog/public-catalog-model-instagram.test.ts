import type { PublicCatalogProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  draftFromProfile,
  hasProfileChanges,
  profileRequest,
} from "./public-catalog-model";

const saved = (instagram: string | null): PublicCatalogProfileReadModel => ({
  description: null,
  instagram,
  publicName: "Minha Loja",
  published: false,
  slug: "minha-loja",
  version: 1,
  whatsapp: null,
});

const withInstagram = (
  profile: PublicCatalogProfileReadModel,
  instagram: string
) => hasProfileChanges({ ...draftFromProfile(profile), instagram }, profile);

describe("o Instagram é comparado pelo valor que o servidor guarda", () => {
  const profile = saved("minhaloja");

  it.each([
    "minhaloja",
    "@minhaloja",
    "MinhaLoja",
    "@MinhaLoja",
    "  @MINHALOJA  ",
  ])("%j sobre minhaloja não é alteração", (typed) => {
    expect(withInstagram(profile, typed)).toBe(false);
  });

  it.each(["@@minhaloja", "minhaloja2", "@outra", ""])(
    "%j sobre minhaloja é alteração",
    (typed) => {
      expect(withInstagram(profile, typed)).toBe(true);
    }
  );

  it("sem Instagram salvo, um @ sozinho e um nome são alteração; só espaços, não", () => {
    const none = saved(null);
    expect(withInstagram(none, "@")).toBe(true);
    expect(withInstagram(none, "  @  ")).toBe(true);
    expect(withInstagram(none, "@loja")).toBe(true);
    expect(withInstagram(none, "   ")).toBe(false);
    expect(withInstagram(none, "")).toBe(false);
  });

  it("o pedido leva o texto como foi digitado, só aparado", () => {
    const draft = { ...draftFromProfile(profile), instagram: "  @MinhaLoja " };
    expect(profileRequest(draft, 1).instagram).toBe("@MinhaLoja");
  });
});
