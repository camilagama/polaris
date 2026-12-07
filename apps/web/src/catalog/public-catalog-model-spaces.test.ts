import { describe, expect, it } from "vitest";
import { draftFromProfile, hasProfileChanges } from "./public-catalog-model";

const BLANK = draftFromProfile(null);

describe("a draft against no saved profile", () => {
  it("is not a change while the Instagram holds only spaces", () => {
    expect(hasProfileChanges({ ...BLANK, instagram: "   " }, null)).toBe(false);
  });

  it("is not a change while the public name holds only spaces", () => {
    expect(hasProfileChanges({ ...BLANK, publicName: "   " }, null)).toBe(
      false
    );
  });
});
