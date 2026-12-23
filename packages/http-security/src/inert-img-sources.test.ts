import { describe, expect, it } from "vitest";
import { securityHeaders } from "./index";

const LOADS_NOTHING = /loads nothing/;

describe("an image source on a profile that loads nothing", () => {
  it.each(["admin", "admin-document", "api", "public-media"] as const)(
    "is refused by %s even with no connect source",
    (profile) => {
      expect(() =>
        securityHeaders(profile, { imgSources: ["https://a.example.com"] })
      ).toThrow(LOADS_NOTHING);
    }
  );
});
