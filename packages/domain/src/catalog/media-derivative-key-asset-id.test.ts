import { describe, expect, it } from "vitest";

import { mediaDerivativeKey } from "./media";

const withVersion = (version: string) =>
  `0199a0a0-0000-${version}000-8000-000000000001`;

describe("the versions of an asset id that mediaDerivativeKey takes", () => {
  it("keys an asset whose id has the first or the last version of the range, 1 and 8", () => {
    for (const version of ["1", "8"]) {
      expect(mediaDerivativeKey(withVersion(version), 320)).toBe(
        `media/derivatives/v1/${withVersion(version)}/320.webp`
      );
    }
  });

  it("refuses an asset id with a version just outside the range, 0 and 9", () => {
    for (const version of ["0", "9"]) {
      expect(() => mediaDerivativeKey(withVersion(version), 320)).toThrow(
        "invalid_media_derivative"
      );
    }
  });
});
