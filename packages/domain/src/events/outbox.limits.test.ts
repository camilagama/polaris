import { describe, expect, it } from "vitest";
import { InvalidOutboxEventError, outboxEvent } from "./outbox";

const base = {
  idempotencyKey: "billing.renewal_cancel_requested:org_1",
  organizationId: "org_1",
  type: "billing.renewal_cancel_requested",
};

describe("an integer in the body", () => {
  it("is accepted up to the largest safe one", () => {
    expect(
      outboxEvent({
        ...base,
        event: { requestedAt: Number.MAX_SAFE_INTEGER },
      }).event
    ).toEqual({ requestedAt: Number.MAX_SAFE_INTEGER });
  });

  it("is refused past it, where two instants share one number", () => {
    for (const requestedAt of [
      Number.MAX_SAFE_INTEGER + 1,
      2 ** 60,
      1e21,
    ]) {
      expect(() => outboxEvent({ ...base, event: { requestedAt } })).toThrow(
        InvalidOutboxEventError
      );
    }
  });
});
