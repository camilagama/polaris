import { describe, expect, it } from "vitest";

import {
  isCalendarDay,
  LEGAL_DOCUMENTS,
  LEGAL_DRAFT_NOTICE,
  withEffectiveFromFallback,
} from "./legal-documents";

describe("a day with text around it", () => {
  it.each(["x2026-10-19", "2026-10-19T00:00"])(
    "is not a calendar day: %s",
    (value) => {
      expect(isCalendarDay(value)).toBe(false);
      expect(withEffectiveFromFallback(LEGAL_DOCUMENTS, value)).toBe(
        LEGAL_DOCUMENTS
      );
    }
  );
});

describe("the draft notice of the legal pages", () => {
  it("is either absent or a visible text, never an empty one the page would hide", () => {
    expect(LEGAL_DRAFT_NOTICE?.trim()).not.toBe("");
  });
});
