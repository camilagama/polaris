import { describe, expect, it } from "vitest";
import { isLegalReviewComplete } from "./retention";

describe("isLegalReviewComplete edges", () => {
  it("is not complete when there is no review or it is still pending", () => {
    expect(isLegalReviewComplete(undefined)).toBe(false);
    expect(isLegalReviewComplete("pending")).toBe(false);
  });

  it("is not complete when the reviewer is only blanks", () => {
    expect(
      isLegalReviewComplete({ reviewedAt: "2026-10-19", reviewedBy: "   " })
    ).toBe(false);
    expect(
      isLegalReviewComplete({ reviewedAt: "2026-10-19", reviewedBy: "Ana" })
    ).toBe(true);
  });
});
