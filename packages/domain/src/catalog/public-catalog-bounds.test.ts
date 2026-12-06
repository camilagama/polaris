import { describe, expect, it } from "vitest";
import {
  InvalidPublicCatalogProfileError,
  MAX_PUBLIC_NAME_LENGTH,
  MAX_SLUG_LENGTH,
  normalizePublicProfile,
  normalizeSlug,
} from "./public-catalog";

const refusalOf = (run: () => unknown) => {
  try {
    run();
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(InvalidPublicCatalogProfileError);
    return (error as InvalidPublicCatalogProfileError).code;
  }
  throw new Error("expected the profile to be refused");
};

const profile = (publicName: string) =>
  normalizePublicProfile({ publicName, slug: "loja-da-ana" });

describe("the longest public address and the longest public name", () => {
  it("takes an address of the longest size and refuses one more", () => {
    const longest = "a".repeat(MAX_SLUG_LENGTH);

    expect(normalizeSlug(longest)).toBe(longest);
    expect(refusalOf(() => normalizeSlug(`${longest}a`))).toBe("invalid_slug");
  });

  it("takes a name of the longest size, counted in characters, and refuses one more", () => {
    const longest = "é".repeat(MAX_PUBLIC_NAME_LENGTH);

    expect(profile(longest).publicName).toBe(longest);
    expect(refusalOf(() => profile(`${longest}é`))).toBe("invalid_name");
  });

  it("counts a character outside the basic plane once", () => {
    const longest = "\u{1F600}".repeat(MAX_PUBLIC_NAME_LENGTH);

    expect(profile(longest).publicName).toBe(longest);
    expect(refusalOf(() => profile(`${longest}\u{1F600}`))).toBe(
      "invalid_name"
    );
  });
});

describe("the first and the last character of each range that is refused in a name", () => {
  it.each([
    ["the delete control", "\u007f"],
    ["the last C1 control", "\u009f"],
    ["the last zero-width mark", "\u200f"],
    ["the first bidirectional embedding", "\u202a"],
    ["the first invisible operator", "\u2060"],
    ["the last invisible operator", "\u2069"],
  ])("refuses %s", (_name, character) => {
    expect(refusalOf(() => profile(`Loja${character}Ana`))).toBe(
      "invalid_name"
    );
  });
});

describe("the character right outside each range that is refused in a name", () => {
  it.each([
    ["the last printable ASCII character", "\u007e"],
    ["the no-break space", "\u00a0"],
    ["the hyphen after the zero-width marks", "\u2010"],
    ["the narrow no-break space", "\u202f"],
    ["the space before the invisible operators", "\u205f"],
    ["the character after the invisible operators", "\u206a"],
  ])("keeps %s", (_name, character) => {
    const name = `Loja${character}Ana`;

    expect(profile(name).publicName).toBe(name);
  });
});
