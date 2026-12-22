import { describe, expect, it } from "vitest";
import { SERVER_EMAIL_PATTERN } from "./email-pattern";

describe("SERVER_EMAIL_PATTERN", () => {
  it.each([
    "ana@loja.com.br",
    "Ana.Silva@Loja.COM",
    "ana-maria.silva@loja.com",
    "o'brien.silva@loja.com",
    "o'brien@loja.com",
    "ana+compras@loja.com",
    "ana_@loja.com",
    "ana_silva@loja.com",
    "ana@loja1.com",
    "ana-@loja.com",
    "ana+@loja.com",
    "a1.b2.c3@loja.com",
    "ana@minha-loja.com",
    "ana@a-b.c-d.com",
    "ana@loja.museum",
    "ana@loja.photography",
    "ana@loja.co",
  ])("accepts %s", (email) => {
    expect(SERVER_EMAIL_PATTERN.test(email)).toBe(true);
  });

  it.each([
    "",
    "ana",
    "ana@",
    "@loja.com",
    "ana@loja",
    "ana@loja.c",
    "ana@loja.c0m",
    "ana@loja.1a",
    "ana@-loja.com",
    "ana@loja.-com",
    "ana@.loja.com",
    "ana@loja..com",
    "ana@loja.com.",
    "ana@@loja.com",
    "ana@loja@loja.com",
    "ana silva@loja.com",
    "ana@lo ja.com",
    " ana@loja.com",
    "ana@loja.com ",
    "ana@loja.com\n",
    "o'@loja.com",
    ".ana@loja.com",
    "ana.@loja.com",
    "ana..silva@loja.com",
    "ana@lo_ja.com",
    "ana,silva@loja.com",
  ])("refuses %j", (email) => {
    expect(SERVER_EMAIL_PATTERN.test(email)).toBe(false);
  });
});
