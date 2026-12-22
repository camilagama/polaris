import { describe, expect, it } from "vitest";
import { OUTBOX_MAX_PENDING } from "./command";
import { OUTBOX_NEAR_LIMIT } from "./outbox-full";

describe("OUTBOX_NEAR_LIMIT", () => {
  it("is nine tenths of the queue limit", () => {
    expect(OUTBOX_NEAR_LIMIT / OUTBOX_MAX_PENDING).toBeCloseTo(0.9, 10);
  });

  it("stays below the limit", () => {
    expect(OUTBOX_NEAR_LIMIT).toBeLessThan(OUTBOX_MAX_PENDING);
    expect(OUTBOX_NEAR_LIMIT).toBeGreaterThan(0);
  });
});
