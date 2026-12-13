import { describe, expect, it } from "vitest";
import {
  InvalidPublicCatalogProfileError,
  normalizePublicProfile,
} from "./public-catalog";

const profile = (
  extra: Partial<Parameters<typeof normalizePublicProfile>[0]>
) =>
  normalizePublicProfile({
    publicName: "Loja da Ana",
    slug: "loja-da-ana",
    ...extra,
  });

const refusalOf = (run: () => unknown) => {
  try {
    run();
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(InvalidPublicCatalogProfileError);
    return (error as InvalidPublicCatalogProfileError).code;
  }
  throw new Error("expected the profile to be refused");
};

describe("the shortest and the longest WhatsApp number of the public profile", () => {
  it("takes 10 digits and 15 digits, and refuses 9 and 16", () => {
    expect(profile({ whatsapp: "1134567890" }).whatsapp).toBe("1134567890");
    expect(profile({ whatsapp: "551198765432100" }).whatsapp).toBe(
      "551198765432100"
    );
    expect(refusalOf(() => profile({ whatsapp: "113456789" }))).toBe(
      "invalid_whatsapp"
    );
    expect(refusalOf(() => profile({ whatsapp: "5511987654321000" }))).toBe(
      "invalid_whatsapp"
    );
  });

  it("counts only the digits that are left after the formatting is removed", () => {
    expect(profile({ whatsapp: "(11) 3456-7890" }).whatsapp).toBe("1134567890");
    expect(refusalOf(() => profile({ whatsapp: "(11) 3456-789" }))).toBe(
      "invalid_whatsapp"
    );
  });
});

describe("the shortest and the longest Instagram name of the public profile", () => {
  it("takes 1 character and 30 characters, with or without the @", () => {
    expect(profile({ instagram: "a" }).instagram).toBe("a");
    expect(profile({ instagram: "@a" }).instagram).toBe("a");
    const longest = "a".repeat(30);
    expect(profile({ instagram: longest }).instagram).toBe(longest);
    expect(profile({ instagram: `@${longest}` }).instagram).toBe(longest);
  });

  it("refuses 31 characters and a lone @", () => {
    expect(refusalOf(() => profile({ instagram: "a".repeat(31) }))).toBe(
      "invalid_instagram"
    );
    expect(refusalOf(() => profile({ instagram: "@" }))).toBe(
      "invalid_instagram"
    );
  });
});

describe("the longest description of the public profile", () => {
  it("takes 280 characters, counted by character and not by code unit, and refuses 281", () => {
    const longest = "\u{1F600}".repeat(280);

    expect(profile({ description: longest }).description).toBe(longest);
    expect(
      refusalOf(() => profile({ description: `${longest}\u{1F600}` }))
    ).toBe("invalid_description");
  });

  it("takes a plain text of 280 characters and refuses 281", () => {
    const longest = "a".repeat(280);

    expect(profile({ description: longest }).description).toBe(longest);
    expect(refusalOf(() => profile({ description: `${longest}a` }))).toBe(
      "invalid_description"
    );
  });
});
