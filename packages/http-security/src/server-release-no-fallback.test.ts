import { describe, expect, it } from "vitest";

import { serverRelease } from "./server-release";

describe("the release without VITE_RELEASE in the environment", () => {
  it("is empty even with the SHA of the CI run there", () => {
    expect(
      serverRelease({
        GITHUB_SHA: "9b3d37ed5c223fba78109e32e9196bb294b35358",
      })
    ).toBe("");
  });
});
