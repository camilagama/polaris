import { describe, expect, it } from "vitest";

import {
  ACTIVATION_NOTICE_REREAD_REASONS,
  ACTIVATION_NOTICE_SKIP_REASONS,
} from "./notices";

const REREAD = [
  "series_stopped",
  "expired",
  "series_window_passed",
  "activated",
  "opted_out",
  "billing_relation",
  "store_not_active",
  "privacy_request_open",
  "internal_store",
  "not_first_owner",
  "email_not_verified",
  "state_changed",
];

describe("the codes a skipped tip is recorded with", () => {
  it("keeps every code the database re-reading answers, in the order it checks them", () => {
    expect(ACTIVATION_NOTICE_REREAD_REASONS).toEqual(REREAD);
  });

  it("keeps every code of the Worker around those of the database", () => {
    expect(ACTIVATION_NOTICE_SKIP_REASONS).toEqual([
      "switched_off",
      ...REREAD,
      "email_not_configured",
      "delivery_window_passed",
      "outside_send_hours",
      "no_recipient",
      "address_suppressed",
    ]);
  });
});
