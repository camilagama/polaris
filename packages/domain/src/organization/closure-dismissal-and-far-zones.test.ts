import { describe, expect, it } from "vitest";
import {
  isClosureNoticeDismissalReason,
  localDayStart,
} from "./closure-deadlines";

describe("the reasons to dismiss the notice of D minus 7 days", () => {
  it("accepts the reasons of the closed list and nothing else", () => {
    for (const reason of [
      "owner_account_deleted",
      "email_not_verified",
      "email_undeliverable",
    ]) {
      expect(isClosureNoticeDismissalReason(reason)).toBe(true);
    }
    for (const reason of ["other", "", "EMAIL_NOT_VERIFIED", null, undefined]) {
      expect(isClosureNoticeDismissalReason(reason)).toBe(false);
    }
  });
});

describe("the start of a local day far from UTC", () => {
  it("is found at 13 and 14 hours ahead", () => {
    expect(localDayStart("2026-01-15", "Pacific/Auckland").toISOString()).toBe(
      "2026-01-14T11:00:00.000Z"
    );
    expect(
      localDayStart("2026-01-15", "Pacific/Kiritimati").toISOString()
    ).toBe("2026-01-14T10:00:00.000Z");
  });
});
