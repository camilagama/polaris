import { describe, expect, it } from "vitest";
import {
  InvalidPublicCatalogProfileError,
  instagramHandle,
  normalizePublicProfile,
} from "./public-catalog";

const savedInstagram = (instagram: string) =>
  normalizePublicProfile({
    instagram,
    publicName: "Minha Loja",
    slug: "minha-loja",
  }).instagram;

function refusalOf(instagram: string): string | undefined {
  try {
    savedInstagram(instagram);
  } catch (error) {
    if (error instanceof InvalidPublicCatalogProfileError) {
      return error.code;
    }
    throw error;
  }
}

describe("o endereço do perfil do Instagram colado vira o nome", () => {
  it.each([
    "https://www.instagram.com/minhaloja",
    "instagram.com/minhaloja/",
    "https://instagram.com/MinhaLoja?igsh=abc123",
    "www.instagram.com/minhaloja#x",
    "http://instagram.com/minhaloja",
    "Instagram.com/minhaloja",
    "HTTPS://WWW.INSTAGRAM.COM/MINHALOJA",
    "  https://www.instagram.com/minhaloja/?igsh=abc123&utm_source=qr  ",
    "https://www.instagram.com/minhaloja/#x",
    "instagram.com/@minhaloja",
  ])("%j vira minhaloja", (link) => {
    expect(instagramHandle(link)).toBe("minhaloja");
    expect(savedInstagram(link)).toBe("minhaloja");
  });

  it("ponto, sublinhado e número do nome ficam", () => {
    expect(savedInstagram("https://instagram.com/minha.loja_1")).toBe(
      "minha.loja_1"
    );
  });
});

describe("o que não é endereço de perfil continua recusado", () => {
  it.each([
    "instagram.com/p/Cabc",
    "https://www.instagram.com/reel/Cabc/",
    "instagram.com/minhaloja/reels",
    "instagram.com/minhaloja//",
    "facebook.com/minhaloja",
    "https://m.instagram.com/minhaloja",
    "meuinstagram.com/minhaloja",
    "instagram.com.br/minhaloja",
    "https://facebook.com/?u=instagram.com/minhaloja",
    "instagram.com/minha loja",
    "instagram.com/",
    "instagram.com/?x=1",
    "https://www.instagram.com/#x",
    "instagram.com//minhaloja",
    "instagram.com/@",
  ])("%j é recusado", (text) => {
    expect(refusalOf(text)).toBe("invalid_instagram");
    expect(instagramHandle(text)).toBe(text.toLowerCase());
  });

  it("instagram.com sem barra cabe no formato do nome e continua aceito", () => {
    expect(savedInstagram("instagram.com")).toBe("instagram.com");
  });

  it("um nome de mais de 30 caracteres no endereço é recusado", () => {
    expect(refusalOf(`instagram.com/${"a".repeat(31)}`)).toBe(
      "invalid_instagram"
    );
  });
});
