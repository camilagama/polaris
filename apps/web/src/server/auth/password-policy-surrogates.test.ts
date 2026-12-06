import { describe, expect, it } from "vitest";
import { normalizePassword, PasswordPolicyError } from "./password-policy";

/**
 * Which strings of UTF-16 the password policy takes as text: a surrogate pair of any value after other
 * characters is text; a high surrogate with no low one after it, and a low one with no high one before it, are
 * refused whatever their value. `normalizePassword` is the first rule, so the answer is the code
 * of the refusal and nothing else is asked of the password.
 */
const PREFIX = "Abcdefg1";

function refusalOf(password: string): string | null {
  try {
    normalizePassword(password);
    return null;
  } catch (error) {
    if (error instanceof PasswordPolicyError) {
      return error.code;
    }
    throw error;
  }
}

describe("a surrogate pair is text", () => {
  it.each([
    ["the lowest pair", "\ud800\udc00"],
    ["the highest pair", "\udbff\udfff"],
    ["a high surrogate with the lowest low one", "\ud83d\udc00"],
    ["a high surrogate with the highest low one", "\ud83d\udfff"],
    ["an emoji", "😀"],
  ])("accepts %s after other characters", (_name, pair) => {
    expect(normalizePassword(`${PREFIX}${pair}`)).toBe(`${PREFIX}${pair}`);
  });
});

describe("a surrogate with no partner is refused", () => {
  it.each([
    ["the last high surrogate at the end", `${PREFIX}\udbff`],
    ["the first high surrogate at the end", `${PREFIX}\ud800`],
    ["a high surrogate followed by a letter", `${PREFIX}\ud83dx`],
    ["a high surrogate followed by a letter, at the start", `\ud83dx${PREFIX}`],
    ["a high surrogate followed by another high one", `${PREFIX}\ud83d\ud83d`],
    [
      "a high surrogate followed by the unit before the low range",
      "\ud800\udbff",
    ],
    [
      "a high surrogate followed by the unit after the low range",
      "\ud800\ue000",
    ],
    ["the first low surrogate alone", `${PREFIX}\udc00`],
    ["the last low surrogate alone", `${PREFIX}\udfff`],
    ["a low surrogate at the start", `\udc00${PREFIX}`],
  ])("refuses %s", (_name, password) => {
    expect(refusalOf(password)).toBe("password_invalid_unicode");
  });
});
