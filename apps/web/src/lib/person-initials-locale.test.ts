import { describe, expect, it } from "vitest";
import { personInitials } from "./person-initials";

describe("personInitials with a lowercase i", () => {
  it("keeps the plain I, never the dotted İ of a Turkish rule", () => {
    expect(personInitials("ivo ilha")).toBe("II");
    expect(personInitials("iara")).toBe("I");
  });
});
