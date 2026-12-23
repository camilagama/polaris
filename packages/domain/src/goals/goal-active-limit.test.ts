import { describe, expect, it } from "vitest";

import { MAX_ACTIVE_GOALS } from "./goal";

describe("the active goals an organization can have", () => {
  it("stops at the 20 of ADR 0055", () => {
    expect(MAX_ACTIVE_GOALS).toBe(20);
  });
});
