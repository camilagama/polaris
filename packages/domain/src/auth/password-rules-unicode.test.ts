import { describe, expect, it } from "vitest";
import {
  hasSpecialCharacter,
  meetsPasswordRequirement,
  passwordStrength,
} from "./password-rules";

describe("numbers and marks outside the plain keyboard", () => {
  it("asks for a decimal digit: a superscript or a fraction does not count", () => {
    expect(meetsPasswordRequirement("Abcdefg²", "number")).toBe(false);
    expect(meetsPasswordRequirement("Abcdefg½", "number")).toBe(false);
    expect(meetsPasswordRequirement("Abcdefg٣", "number")).toBe(true);
  });

  it("does not take a superscript or a fraction as a special character", () => {
    expect(hasSpecialCharacter("Abcdefg1²")).toBe(false);
    expect(passwordStrength("Abcdefg1½")).toBe(3);
  });

  // NFC has no single code point for q with an acute accent, so the mark stays on its own
  it("does not take an accent that stays apart from its letter as a special character", () => {
    expect(hasSpecialCharacter("Senha2026q\u0301")).toBe(false);
    expect(passwordStrength("Senha2026q\u0301")).toBe(3);
  });

  it("shows typed spaces as a weak password, not as nothing typed", () => {
    expect(passwordStrength("   ")).toBe(1);
  });
});
