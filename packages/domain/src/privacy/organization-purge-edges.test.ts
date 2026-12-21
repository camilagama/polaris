import { describe, expect, it } from "vitest";
import {
  ORGANIZATION_PURGE_STALLED_ATTEMPTS,
  ORGANIZATION_PURGE_STALLED_WINDOW_HOURS,
  organizationPurgeRefusalMessage,
} from "./organization-purge";

const SCOPE =
  "organization_profile, customers, sales, inventory_catalog, media";

describe("the stalled purge thresholds", () => {
  it("pins the stalled thresholds the job and the database share: 3 attempts, 24 hours", () => {
    expect(ORGANIZATION_PURGE_STALLED_ATTEMPTS).toBe(3);
    expect(ORGANIZATION_PURGE_STALLED_WINDOW_HOURS).toBe(24);
  });
});

describe("the scope an operator reads in a refusal", () => {
  it.each([
    "privacy_scope_incomplete",
    "privacy_scope_covers_kept_data",
  ] as const)(
    "lists the categories of %s separated by a comma and a space",
    (code) => {
      expect(organizationPurgeRefusalMessage(code)).toContain(SCOPE);
    }
  );
});
