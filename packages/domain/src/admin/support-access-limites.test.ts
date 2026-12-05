import { describe, expect, it } from "vitest";
import {
  InvalidSupportRequestError,
  MAX_CASE_RESOLUTION_LENGTH,
  normalizeLegalHoldReviewAt,
  normalizeResolution,
} from "./support-access";

const NOW = new Date("2026-12-04T12:00:00.000Z");

function codeOf(run: () => unknown) {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidSupportRequestError);
    return (error as InvalidSupportRequestError).code;
  }
  return null;
}

const reviewAt = (value: string) => normalizeLegalHoldReviewAt(value, NOW);
const reviewRefusal = (value: string) => codeOf(() => reviewAt(value));

describe("the resolution of a case", () => {
  it("has a limit of 500 characters", () => {
    expect(MAX_CASE_RESOLUTION_LENGTH).toBe(500);
  });

  it("accepts 500 characters and refuses 501", () => {
    const of500 = "a".repeat(500);
    expect(normalizeResolution(of500)).toBe(of500);
    expect(codeOf(() => normalizeResolution("a".repeat(501)))).toBe(
      "invalid_case_resolution"
    );
  });

  it("counts characters, not bytes: 500 accented letters of 2 bytes each are accepted", () => {
    const accented = "\u00e9".repeat(500);
    expect(new TextEncoder().encode(accented).length).toBe(1000);
    expect(normalizeResolution(accented)).toBe(accented);
    expect(codeOf(() => normalizeResolution("\u00e9".repeat(501)))).toBe(
      "invalid_case_resolution"
    );
  });

  it("counts characters, not UTF-16 units: 500 emoji are accepted and 501 are refused", () => {
    const emoji = "\u{1F600}".repeat(500);
    expect(emoji.length).toBe(1000);
    expect(normalizeResolution(emoji)).toBe(emoji);
    expect(codeOf(() => normalizeResolution("\u{1F600}".repeat(501)))).toBe(
      "invalid_case_resolution"
    );
  });

  it("measures the text after the spaces around it are removed", () => {
    const of500 = "b".repeat(500);
    expect(normalizeResolution(`  ${of500}  `)).toBe(of500);
  });
});

describe("the hour of a review date", () => {
  it("accepts hour 23 and refuses hour 24", () => {
    expect(reviewAt("2026-12-10T23:00:00Z")).toBe("2026-12-10T23:00:00.000Z");
    expect(reviewRefusal("2026-12-10T24:00:00Z")).toBe("invalid_review_at");
  });
});

describe("the minute and second of a review date", () => {
  it("accepts minute 59 and refuses minute 60", () => {
    expect(reviewAt("2026-12-10T10:59:00Z")).toBe("2026-12-10T10:59:00.000Z");
    expect(reviewRefusal("2026-12-10T10:60:00Z")).toBe("invalid_review_at");
  });

  it("accepts second 59 and refuses second 60", () => {
    expect(reviewAt("2026-12-10T10:00:59Z")).toBe("2026-12-10T10:00:59.000Z");
    expect(reviewRefusal("2026-12-10T10:00:60Z")).toBe("invalid_review_at");
  });
});

describe("the offset of a review date", () => {
  it("accepts offset hour 23 and refuses offset hour 24", () => {
    expect(reviewAt("2026-12-10T23:00:00+23:00")).toBe(
      "2026-12-10T00:00:00.000Z"
    );
    expect(reviewAt("2026-12-10T23:00:00-23:00")).toBe(
      "2026-12-11T22:00:00.000Z"
    );
    expect(reviewRefusal("2026-12-10T23:00:00+24:00")).toBe(
      "invalid_review_at"
    );
    expect(reviewRefusal("2026-12-10T23:00:00-24:00")).toBe(
      "invalid_review_at"
    );
  });

  it("accepts offset minute 59 and refuses offset minute 60", () => {
    expect(reviewAt("2026-12-10T10:00:00+05:59")).toBe(
      "2026-12-10T04:01:00.000Z"
    );
    expect(reviewRefusal("2026-12-10T10:00:00+05:60")).toBe(
      "invalid_review_at"
    );
  });
});
