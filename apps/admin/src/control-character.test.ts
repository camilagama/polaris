import { describe, expect, it } from "vitest";
import { hasControlCharacter } from "./control-character";

describe("hasControlCharacter", () => {
  it.each(["a\u0000b", "a\u001fb", "a\u007fb"])("finds one in %j", (text) => {
    expect(hasControlCharacter(text)).toBe(true);
  });

  it.each(["", "a b", "~", "ação 🙂"])("finds none in %j", (text) => {
    expect(hasControlCharacter(text)).toBe(false);
  });
});
