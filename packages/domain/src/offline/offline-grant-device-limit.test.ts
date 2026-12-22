import { describe, expect, it } from "vitest";
import { MAX_ACTIVE_DEVICES_PER_USER } from "./offline-grant";

describe("device limit", () => {
  // the value of ADR 0028; the database gate counts up to the constant itself, so it follows a change of it
  it("is 20 live devices for each user", () => {
    expect(MAX_ACTIVE_DEVICES_PER_USER).toBe(20);
  });
});
