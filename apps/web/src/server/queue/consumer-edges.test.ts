import { outboxIdempotencyKey } from "@polaris/domain/events/outbox";
import { queueEnvelope } from "@polaris/domain/events/queue-envelope";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  handleQueueBatch,
  type QueueHandler,
  type QueueMessage,
  queueLaneOf,
} from "./consumer";
import {
  createInMemoryProcessingLedger,
  type ProcessingLedger,
} from "./processing-ledger";

const EXPORT = "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";

const sent = queueEnvelope({
  attempt: 1,
  correlationId: "req-1",
  event: { exportId: EXPORT },
  eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2c",
  idempotencyKey: outboxIdempotencyKey("data_export.requested", EXPORT),
  organizationId: "org_1",
  type: "data_export.requested",
});

describe("queueLaneOf", () => {
  it("recognizes only a whole queue name: a prefix or a trailing part of another name is not a lane", () => {
    expect(queueLaneOf("polaris-default")).toBe("default");
    expect(queueLaneOf("old-polaris-default")).toBeUndefined();
    expect(queueLaneOf("polaris-default.old")).toBeUndefined();
    expect(queueLaneOf("polaris-default_x")).toBeUndefined();
    expect(queueLaneOf("polaris-defaults")).toBeUndefined();
  });
});

describe("the SQLSTATE logged when the ledger is unavailable", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function failWith(code: string) {
    const real = createInMemoryProcessingLedger();
    const ledger: ProcessingLedger = {
      ...real,
      claim: () => Promise.reject(Object.assign(new Error("down"), { code })),
    };
    const message = {
      ack: vi.fn(),
      attempts: 1,
      body: sent,
      id: "msg-1",
      retry: vi.fn(),
    } satisfies QueueMessage;
    const handler = vi.fn<QueueHandler>().mockResolvedValue(undefined);
    await handleQueueBatch(
      { messages: [message], queue: "polaris-default" },
      { handlers: { "data_export.requested": handler }, ledger }
    );
    expect(message.retry).toHaveBeenCalledOnce();
    const record = vi
      .mocked(console.error)
      .mock.calls.map(
        ([entry]) => entry as { event?: string; sqlState?: string }
      )
      .find((entry) => entry.event === "queue_ledger_unavailable");
    expect(record).toBeDefined();
    return record as { sqlState?: string };
  }

  it("is a code of five characters", async () => {
    expect((await failWith("40001")).sqlState).toBe("40001");
  });

  it("is left out for a code of another length, such as a network error code", async () => {
    for (const code of ["E123", "E12345", "ECONNRESET"]) {
      // biome-ignore lint/performance/noAwaitInLoops: each code is logged by its own run
      expect((await failWith(code)).sqlState).toBeUndefined();
      vi.mocked(console.error).mockClear();
    }
  });
});
