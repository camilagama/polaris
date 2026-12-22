import { describe, expect, it } from "vitest";
import { isOneOf } from "./is-one-of";

const KINDS = ["name", "amount"] as const;

describe("isOneOf com valores que só se parecem com os da lista", () => {
  it("não aceita espaço em volta", () => {
    expect(isOneOf(KINDS, " name")).toBe(false);
    expect(isOneOf(KINDS, "amount ")).toBe(false);
    expect(isOneOf(KINDS, "\tname\n")).toBe(false);
  });

  it("não aceita só o começo, o fim ou um pedaço de um valor da lista", () => {
    expect(isOneOf(KINDS, "nam")).toBe(false);
    expect(isOneOf(KINDS, "namex")).toBe(false);
    expect(isOneOf(KINDS, "xname")).toBe(false);
    expect(isOneOf(KINDS, "name,amount")).toBe(false);
  });

  it("não aceita nada de uma lista vazia", () => {
    expect(isOneOf([], "name")).toBe(false);
  });
});
