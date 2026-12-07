import { describe, expect, it } from "vitest";
import { RETURN_AFTER_MS, RETURN_WINDOW_MS, SETTLE_MS } from "./update-model";

describe("the times that decide when a waiting new version goes in", () => {
  it("are 2 hours to settle, 5 minutes away to count as a return and 30 seconds to take it in", () => {
    expect(SETTLE_MS).toBe(2 * 60 * 60 * 1000);
    expect(RETURN_AFTER_MS).toBe(5 * 60 * 1000);
    expect(RETURN_WINDOW_MS).toBe(30 * 1000);
  });
});
