import type { PublicCatalogProfileReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { draftFromProfile, hasProfileChanges } from "./public-catalog-model";

const saved = (
  contact: Pick<PublicCatalogProfileReadModel, "instagram" | "whatsapp">
): PublicCatalogProfileReadModel => ({
  description: null,
  publicName: "Minha Loja",
  published: false,
  slug: "minha-loja",
  version: 1,
  ...contact,
});

const changed = (
  profile: PublicCatalogProfileReadModel,
  edit: { instagram?: string; whatsapp?: string }
) => hasProfileChanges({ ...draftFromProfile(profile), ...edit }, profile);

describe("a tela compara contato pela mesma limpeza do domínio", () => {
  const profile = saved({ instagram: "minhaloja", whatsapp: "11912345678" });

  it.each([" @MinhaLoja ", "MINHALOJA"])(
    "Instagram %j equivale ao salvo",
    (instagram) => {
      expect(changed(profile, { instagram })).toBe(false);
    }
  );

  it.each(["(11) 91234-5678", "+55 11 91234.5678", " 11912345678 "])(
    "WhatsApp %j equivale ao salvo quando os dígitos batem",
    (whatsapp) => {
      const withCode = whatsapp.includes("+55");
      const base = saved({
        instagram: "minhaloja",
        whatsapp: withCode ? "5511912345678" : "11912345678",
      });
      expect(changed(base, { whatsapp })).toBe(false);
    }
  );

  it("o @ sozinho é alteração: o servidor o recusa e a tela deixa enviar", () => {
    expect(changed(profile, { instagram: "@" })).toBe(true);
  });
});
