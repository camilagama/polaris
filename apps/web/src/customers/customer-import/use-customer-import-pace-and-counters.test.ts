import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it, vi } from "vitest";
import {
  IMPORT_CALL_INTERVAL_MS,
  REGIME_PAUSE_STEPS_MS,
} from "../../catalog/product-import-send";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { MemoryOutboxStorage } from "../../offline/outbox/memory-storage";
import { Outbox } from "../../offline/outbox/outbox";
import type { OfflineRuntime } from "../../offline/runtime/offline-runtime";
import { syncOutbox } from "../../offline/sync-runner";
import { FakeCustomerServer, FakeWriter } from "../../offline/test-support";
import type { CustomerImportRow } from "./customer-import-model";
import {
  createCustomerRun,
  deviceSender,
  runCustomerImport,
  type SendRow,
} from "./use-customer-import";

vi.mock("../../lib/orpc", () => ({ orpcClient: { customer: {} } }));

type Outcome = "created" | "cut" | "rate_limited" | "refused" | "transient";

class RpcFailure extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

function rowsOf(count: number): CustomerImportRow[] {
  return Array.from({ length: count }, (_, index) => ({
    profile: {
      email: null,
      name: `Cliente ${index}`,
      notes: null,
      phone: `11${String(index).padStart(9, "0")}`,
    },
    rowNumber: index + 2,
    source: {
      email: "",
      name: `Cliente ${index}`,
      notes: "",
      phone: `11${String(index).padStart(9, "0")}`,
    },
  }));
}

function fakeClock() {
  const state = { at: 1_000_000, waits: [] as number[] };
  return {
    now: () => state.at,
    state,
    wait: (ms: number) => {
      state.waits.push(ms);
      state.at += ms;
      return Promise.resolve();
    },
  };
}

function failureOf(outcome: Exclude<Outcome, "created">): Error {
  switch (outcome) {
    case "cut":
      return Object.assign(new Error("cut"), {
        data: { reason: "platform_cut" },
        status: 503,
      });
    case "rate_limited":
      return new RpcFailure("TOO_MANY_REQUESTS");
    case "refused":
      return new RpcFailure("BAD_REQUEST");
    default:
      return new Error("customer_not_confirmed");
  }
}

function scripted(script: Record<number, Outcome[]>): SendRow {
  const next = new Map<number, number>();
  return (row) => {
    const at = next.get(row.rowNumber) ?? 0;
    next.set(row.rowNumber, at + 1);
    const outcome = script[row.rowNumber]?.[at] ?? "created";
    if (outcome === "created") {
      return Promise.resolve({ kind: "created" });
    }
    return Promise.reject(failureOf(outcome));
  };
}

describe("the pace between two sends of the customer import", () => {
  it("waits only what is left of the interval", async () => {
    const times = [1_000_000, 1_003_000, 1_003_000];
    const waits: number[] = [];
    const stop = await runCustomerImport(
      createCustomerRun(rowsOf(2), "server"),
      {
        now: () => times.shift() ?? 1_003_000,
        retryAfterMs: () => null,
        send: scripted({}),
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      }
    );
    expect(stop).toEqual({ kind: "done" });
    expect(waits).toEqual([IMPORT_CALL_INTERVAL_MS - 3000]);
  });

  it("waits the whole interval, not more, when the clock of the device went back", async () => {
    const times = [1_000_000, 400_000, 400_000];
    const waits: number[] = [];
    const stop = await runCustomerImport(
      createCustomerRun(rowsOf(2), "server"),
      {
        now: () => times.shift() ?? 400_000,
        retryAfterMs: () => null,
        send: scripted({}),
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      }
    );
    expect(stop).toEqual({ kind: "done" });
    expect(waits).toEqual([IMPORT_CALL_INTERVAL_MS]);
  });
});

describe("the counters of the customer import start over when a row is answered", () => {
  it("stops after the third refusal in a row for being too fast, with no fourth try", async () => {
    const send = vi.fn<SendRow>(() =>
      Promise.reject(failureOf("rate_limited"))
    );
    const stop = await runCustomerImport(
      createCustomerRun(rowsOf(1), "server"),
      { ...fakeClock(), retryAfterMs: () => null, send }
    );
    expect(stop).toEqual({ kind: "rate_limited" });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("counts the refusals for being too fast again from zero on each row", async () => {
    const run = createCustomerRun(rowsOf(2), "server");
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: scripted({
        2: ["rate_limited", "rate_limited"],
        3: ["rate_limited", "rate_limited"],
      }),
    });
    expect(stop).toEqual({ kind: "done" });
    expect(run.results.size).toBe(2);
  });

  it("gives each row its own two retries after a lost answer", async () => {
    const run = createCustomerRun(rowsOf(2), "server");
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: scripted({ 2: ["transient", "transient"], 3: ["transient"] }),
    });
    expect(stop).toEqual({ kind: "done" });
    expect(run.results.size).toBe(2);
  });

  it("does not carry the retries of a row the server refused to the next one", async () => {
    const run = createCustomerRun(rowsOf(2), "server");
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: scripted({
        2: ["transient", "transient", "refused"],
        3: ["transient"],
      }),
    });
    expect(stop).toEqual({ kind: "done" });
    expect(run.results.get(2)).toEqual({
      code: "BAD_REQUEST",
      kind: "refused",
    });
    expect(run.results.get(3)).toEqual({ kind: "created" });
  });

  it("starts the pauses of the platform's cut over at the first step on the next row", async () => {
    const run = createCustomerRun(rowsOf(2), "server");
    const clock = fakeClock();
    const stop = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: scripted({ 2: ["cut"], 3: ["cut"] }),
    });
    expect(stop).toEqual({ kind: "done" });
    expect(
      clock.state.waits.filter((ms) => ms >= REGIME_PAUSE_STEPS_MS[0])
    ).toEqual([REGIME_PAUSE_STEPS_MS[0], REGIME_PAUSE_STEPS_MS[0]]);
  });
});

describe("the sync after each customer queued on the device", () => {
  const key = { id: "k1", secret: "s".repeat(40) };
  const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
  const organizationId = "org-1";
  const now = new Date("2026-10-14T12:30:00.000Z");

  it("syncs the queue of each customer without pulling the store back", async () => {
    const lease = await signOfflineLease(
      buildOfflineLeaseClaims({
        capabilities: ["customer:update"],
        deviceId,
        epoch: 0,
        expiresAt: new Date(now.getTime() + 24 * 3_600_000),
        grantId: "0199c2d0-0000-7000-8000-000000000384",
        issuedAt: new Date(now.getTime() - 3_600_000),
        organizationId,
        userId: "user-1",
      }),
      key
    );
    const outbox = new Outbox({
      deviceId,
      now: () => now,
      organizationId,
      storage: new MemoryOutboxStorage(),
      userId: "user-1",
    });
    const writer = new FakeWriter();
    const server = new FakeCustomerServer();
    const syncNow = vi.fn(async (_options?: { pull?: boolean }) => {
      await syncOutbox({ outbox, push: server.push });
    });
    const runtime = {
      context: () => ({ deviceId, lease, organizationId, outbox, writer }),
      syncNow,
    } as unknown as OfflineRuntime;
    const stop = await runCustomerImport(
      createCustomerRun(rowsOf(2), "device"),
      {
        ...fakeClock(),
        retryAfterMs: () => null,
        send: deviceSender(runtime, organizationId),
      }
    );
    expect(stop).toEqual({ kind: "done" });
    expect(syncNow).toHaveBeenCalledTimes(2);
    for (const call of syncNow.mock.calls) {
      expect(call).toEqual([{ pull: false }]);
    }
  });
});
