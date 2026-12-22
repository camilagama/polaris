import { outboxIdempotencyKey } from "@polaris/domain/events/outbox";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type DispatchedEvent,
  type DispatchStore,
  dispatchOutbox,
} from "./dispatcher";

const EXPORT = "0199a1b2-c3d4-7e5f-8a6b-aaaaaaaaaaaa";

const ROW: DispatchedEvent = {
  attempts: 1,
  correlationId: "req-1",
  event: { exportId: EXPORT },
  id: "0199a1b2-c3d4-7e5f-9a6b-00000000000a",
  idempotencyKey: outboxIdempotencyKey("data_export.requested", EXPORT),
  organizationId: "org_1",
  recovered: false,
  type: "data_export.requested",
};

describe("an outbox event whose queue is not bound in this deploy", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is given back to stay pending and logged as the dispatcher's own refusal, not as a crash on a missing producer", async () => {
    const store = {
      claimOutboxEvents: vi.fn<DispatchStore["claimOutboxEvents"]>(() =>
        Promise.resolve([ROW])
      ),
      markOutboxEventsDispatched: vi.fn<
        DispatchStore["markOutboxEventsDispatched"]
      >(() => Promise.resolve(0)),
      releaseOutboxEvents: vi.fn<DispatchStore["releaseOutboxEvents"]>(
        (events) => Promise.resolve(events.length)
      ),
    } satisfies DispatchStore;

    await dispatchOutbox({ queues: {}, store });

    expect(store.releaseOutboxEvents).toHaveBeenCalledWith([
      expect.objectContaining({ attempts: 1, id: ROW.id }),
    ]);

    expect(console.error).toHaveBeenCalledWith(
      expect.objectContaining({
        errorClass: "Error",
        event: "outbox_send_failed",
        queue: "default",
      })
    );
  });
});
