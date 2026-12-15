import { describe, expect, it } from "vitest";
import {
  instagramHandle,
  normalizePublicProfile,
  whatsappDigits,
} from "./public-catalog";

const profileWith = (contact: { instagram?: string; whatsapp?: string }) =>
  normalizePublicProfile({
    description: null,
    publicName: "Minha Loja",
    slug: "minha-loja",
    ...contact,
  });

describe("whatsappDigits", () => {
  it.each([
    ["(11) 91234-5678", "11912345678"],
    ["+55 11 91234.5678", "5511912345678"],
    [" 11912345678 ", "11912345678"],
    ["11\t91234\n5678", "11912345678"],
    ["", ""],
  ])("%j vira %j", (raw, digits) => {
    expect(whatsappDigits(raw)).toBe(digits);
  });

  it("não valida: letras e barras ficam", () => {
    expect(whatsappDigits("11/91234-abcd")).toBe("11/91234abcd");
  });

  it("dá o mesmo número que normalizePublicProfile guarda", () => {
    for (const raw of [
      "(11) 91234-5678",
      "+55 11 91234.5678",
      " 11912345678 ",
    ]) {
      expect(profileWith({ whatsapp: raw }).whatsapp).toBe(whatsappDigits(raw));
    }
  });
});

describe("instagramHandle", () => {
  it.each([
    [" @MinhaLoja ", "minhaloja"],
    ["MINHALOJA", "minhaloja"],
    ["minhaloja", "minhaloja"],
    ["@", ""],
    ["@@minhaloja", "@minhaloja"],
    ["", ""],
  ])("%j vira %j", (raw, handle) => {
    expect(instagramHandle(raw)).toBe(handle);
  });

  it("dá o mesmo usuário que normalizePublicProfile guarda", () => {
    for (const raw of [" @MinhaLoja ", "MINHALOJA", "minha.loja_1"]) {
      expect(profileWith({ instagram: raw }).instagram).toBe(
        instagramHandle(raw)
      );
    }
  });
});
