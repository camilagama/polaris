import { describe, expect, it } from "vitest";
import { outboxIdempotencyKey } from "./outbox";
import {
  InvalidQueueEnvelopeError,
  parseQueueEnvelope,
} from "./queue-envelope";

const EXPORT = "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";
const EVENT = "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2c";

const raw = {
  attempt: 1,
  correlationId: "req-1",
  event: { exportId: EXPORT },
  eventId: EVENT,
  idempotencyKey: outboxIdempotencyKey("data_export.requested", EXPORT),
  organizationId: "org_1",
  type: "data_export.requested",
  version: 1,
};

describe("the event ID of an envelope", () => {
  it("is the UUID as text, whole", () => {
    expect(parseQueueEnvelope(raw).eventId).toBe(EVENT);
  });

  it("is refused when text follows the UUID", () => {
    expect(() =>
      parseQueueEnvelope({ ...raw, eventId: `${EVENT}-extra` })
    ).toThrow(InvalidQueueEnvelopeError);
  });

  it("is refused when it is not text, even if its string form is a UUID", () => {
    expect(() => parseQueueEnvelope({ ...raw, eventId: [EVENT] })).toThrow(
      InvalidQueueEnvelopeError
    );
    expect(() =>
      parseQueueEnvelope({ ...raw, eventId: { toString: () => EVENT } })
    ).toThrow(InvalidQueueEnvelopeError);
  });
});
