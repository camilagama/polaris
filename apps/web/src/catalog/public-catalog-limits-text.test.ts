import {
  InvalidPublicCatalogProfileError,
  normalizePublicProfile,
} from "@polaris/domain/catalog/public-catalog";
import { describe, expect, it } from "vitest";
import { profileRefusalText } from "./public-catalog-errors";

const INSTAGRAM_LIMIT = /até (\d+) caracteres/;
const WHATSAPP_RANGE = /de (\d+) a (\d+) números/;
const NEVER_MATCHES = /nunca casa (\d+)/;
const ANY_NUMBER = /(\d+)/;
const LOST_NUMBERS = /não tem mais os números/;

function numbersIn(reason: string, pattern: RegExp, count: number): number[] {
  const text = profileRefusalText(reason);
  const found = text === undefined ? null : pattern.exec(text);
  if (found === null) {
    throw new Error(
      `O texto de ${reason} não tem mais os números no formato esperado (${pattern}); ajuste a extração junto com a frase: ${text}`
    );
  }
  const numbers = found.slice(1, count + 1).map(Number);
  if (numbers.length !== count || numbers.some(Number.isNaN)) {
    throw new Error(`Os números do texto de ${reason} não são extraíveis.`);
  }
  return numbers;
}

function refusalOf(profile: {
  instagram?: string;
  whatsapp?: string;
}): string | null {
  try {
    normalizePublicProfile({
      publicName: "Loja",
      slug: "loja-teste",
      ...profile,
    });
    return null;
  } catch (error) {
    if (error instanceof InvalidPublicCatalogProfileError) {
      return error.code;
    }
    throw error;
  }
}

const letters = (length: number) => "a".repeat(length);
const digits = (length: number) => "9".repeat(length);

describe("limites de contato do catálogo público, presos à frase da tela", () => {
  it("o Instagram aceita o tamanho que a frase diz e recusa um a mais", () => {
    const [limit] = numbersIn("invalid_instagram", INSTAGRAM_LIMIT, 1) as [
      number,
    ];

    expect(limit).toBeGreaterThan(1);
    expect(refusalOf({ instagram: letters(limit) })).toBeNull();
    expect(refusalOf({ instagram: letters(limit + 1) })).toBe(
      "invalid_instagram"
    );
  });

  it("o WhatsApp aceita o mínimo e o máximo que a frase diz e recusa um a menos e um a mais", () => {
    const [min, max] = numbersIn("invalid_whatsapp", WHATSAPP_RANGE, 2) as [
      number,
      number,
    ];

    expect(min).toBeLessThan(max);
    expect(refusalOf({ whatsapp: digits(min) })).toBeNull();
    expect(refusalOf({ whatsapp: digits(max) })).toBeNull();
    expect(refusalOf({ whatsapp: digits(min - 1) })).toBe("invalid_whatsapp");
    expect(refusalOf({ whatsapp: digits(max + 1) })).toBe("invalid_whatsapp");
  });

  it("reprova com mensagem clara quando a frase perde o número", () => {
    expect(() => numbersIn("invalid_instagram", NEVER_MATCHES, 1)).toThrow(
      LOST_NUMBERS
    );
    expect(() => numbersIn("motivo_inexistente", ANY_NUMBER, 1)).toThrow(
      LOST_NUMBERS
    );
  });
});
