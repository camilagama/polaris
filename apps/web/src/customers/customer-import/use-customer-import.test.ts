import type { LocalCustomerReadModel } from "@polaris/contracts";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stepAfter } from "../../catalog/product-import/import-model";
import { IMPORT_CALL_INTERVAL_MS } from "../../catalog/product-import-send";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { MemoryOutboxStorage } from "../../offline/outbox/memory-storage";
import { Outbox } from "../../offline/outbox/outbox";
import type { OfflineRuntime } from "../../offline/runtime/offline-runtime";
import { syncOutbox } from "../../offline/sync-runner";
import { FakeCustomerServer, FakeWriter } from "../../offline/test-support";
import type { CustomerImportRow } from "./customer-import-model";
import {
  type CustomerImportRun,
  createCustomerRun,
  deviceSender,
  runCustomerImport,
  type SendRow,
  serverSender,
  skipStuckRow,
} from "./use-customer-import";

const orpc = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    customer: {
      create: orpc.create,
      findPossibleDuplicates: orpc.findPossibleDuplicates,
    },
  },
}));

const ORGANIZATION = "org-1";
const NAME = "Maria Aparecida dos Santos";
const PHONE = "(11) 98888-7777";
const EMAIL = "maria.aparecida@exemplo.com";

function rowsOf(count: number): CustomerImportRow[] {
  return Array.from({ length: count }, (_, index) => ({
    profile: {
      email: `c${index}@x.com`,
      name: `Cliente ${index}`,
      notes: null,
      phone: `11${String(index).padStart(9, "0")}`,
    },
    rowNumber: index + 2,
    source: {
      email: `c${index}@x.com`,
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

beforeEach(() => {
  orpc.create.mockReset();
  orpc.findPossibleDuplicates.mockReset();
});

class RpcFailure extends Error {
  readonly code: string;
  constructor(code: string, message = code) {
    super(message);
    this.code = code;
  }
}

describe("AC-CD1-3: the key of each row is born once", () => {
  it("names a command and a customer for every row, all different, at the moment the run is made", () => {
    const run = createCustomerRun(rowsOf(50), "device");
    expect(new Set(run.rows.map((row) => row.commandId)).size).toBe(50);
    expect(new Set(run.rows.map((row) => row.customerId)).size).toBe(50);
    const again = createCustomerRun(rowsOf(50), "device");
    expect(again.rows[0]?.commandId).not.toBe(run.rows[0]?.commandId);
  });

  it("sends the same command and customer IDs when a row is sent again after a lost answer, and when the run continues", async () => {
    const run = createCustomerRun(rowsOf(3), "device");
    const clock = fakeClock();
    const seen: string[] = [];
    let failuresLeft = 3;
    const send: SendRow = (row) => {
      seen.push(`${row.rowNumber}:${row.commandId}:${row.customerId}`);
      if (row.rowNumber === 3 && failuresLeft > 0) {
        failuresLeft -= 1;
        return Promise.reject(new Error("customer_not_confirmed"));
      }
      return Promise.resolve({ kind: "created" });
    };
    const first = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send,
    });
    expect(first.kind).toBe("interrupted");
    expect(run.nextIndex).toBe(1);
    const second = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send,
    });
    expect(second.kind).toBe("done");
    const [, thirdRow] = run.rows;
    const sentForRowThree = seen.filter((line) => line.startsWith("3:"));
    expect(sentForRowThree).toHaveLength(4);
    expect(new Set(sentForRowThree).size).toBe(1);
    expect(sentForRowThree[0]).toBe(
      `3:${thirdRow?.commandId}:${thirdRow?.customerId}`
    );
    expect(seen.filter((line) => line.startsWith("2:"))).toHaveLength(1);
  });
});

describe("the run", () => {
  it("sends one row at a time, in the order of the file, and answers every row", async () => {
    const run = createCustomerRun(rowsOf(4), "server");
    const clock = fakeClock();
    const order: number[] = [];
    const stop = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: (row) => {
        order.push(row.rowNumber);
        return Promise.resolve({ kind: "created" });
      },
    });
    expect(stop).toEqual({ kind: "done" });
    expect(order).toEqual([2, 3, 4, 5]);
    expect(
      [...run.results.values()].every((result) => result.kind === "created")
    ).toBe(true);
  });

  it("AC-CD1-4: a row the server refuses is told apart and the rows after it still go", async () => {
    const run = createCustomerRun(rowsOf(3), "server");
    const clock = fakeClock();
    const stop = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: (row) =>
        row.rowNumber === 3
          ? Promise.reject(new RpcFailure("BAD_REQUEST"))
          : Promise.resolve({ kind: "created" }),
    });
    expect(stop).toEqual({ kind: "done" });
    expect(run.results.get(2)).toEqual({ kind: "created" });
    expect(run.results.get(3)).toEqual({
      code: "BAD_REQUEST",
      kind: "refused",
    });
    expect(run.results.get(4)).toEqual({ kind: "created" });
  });

  it("pauses for the regime of the platform with growing steps, sends the same row again, and never gives up on it", async () => {
    const run = createCustomerRun(rowsOf(2), "server");
    const clock = fakeClock();
    const cut = Object.assign(new Error("cut"), {
      data: { reason: "platform_cut" },
      status: 503,
    });
    let cuts = 4;
    const ids: string[] = [];
    const stop = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: (row) => {
        ids.push(row.commandId);
        if (row.rowNumber === 2 && cuts > 0) {
          cuts -= 1;
          return Promise.reject(cut);
        }
        return Promise.resolve({ kind: "created" });
      },
    });
    expect(stop).toEqual({ kind: "done" });
    expect(clock.state.waits.filter((ms) => ms >= 120_000)).toEqual([
      120_000, 300_000, 600_000, 600_000,
    ]);
    expect(new Set(ids.slice(0, 5)).size).toBe(1);
  });

  it("stops for good when the server refuses the call itself (session, permission)", async () => {
    const run = createCustomerRun(rowsOf(3), "server");
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: () => Promise.reject(new RpcFailure("FORBIDDEN")),
    });
    expect(stop.kind).toBe("refused");
    expect(run.nextIndex).toBe(0);
  });

  it("sends a row again twice at most, then stops without losing the place", async () => {
    const run = createCustomerRun(rowsOf(2), "server");
    const send = vi.fn<SendRow>(() =>
      Promise.reject(new RpcFailure("SERVICE_UNAVAILABLE"))
    );
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send,
    });
    expect(stop.kind).toBe("interrupted");
    expect(send).toHaveBeenCalledTimes(3);
    expect(run.nextIndex).toBe(0);
  });

  it("waits for what the server asked after a 429, sends the same row again, and gives up after three in a row", async () => {
    const run = createCustomerRun(rowsOf(1), "server");
    const clock = fakeClock();
    let calls = 0;
    const send: SendRow = () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new RpcFailure("TOO_MANY_REQUESTS"))
        : Promise.resolve({ kind: "created" });
    };
    const stop = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => 30_000,
      send,
    });
    expect(stop).toEqual({ kind: "done" });
    expect(clock.state.waits).toContain(30_000);

    const stuck = createCustomerRun(rowsOf(1), "server");
    const refused = await runCustomerImport(stuck, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: () => Promise.reject(new RpcFailure("TOO_MANY_REQUESTS")),
    });
    expect(refused).toEqual({ kind: "rate_limited" });
    expect(stuck.attempts.get(2)).toBe(0);
  });

  it("stops at once when the screen aborts, with the row on its way unanswered", async () => {
    const run = createCustomerRun(rowsOf(3), "server");
    const controller = new AbortController();
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: () => {
        controller.abort();
        return Promise.reject(new Error("aborted"));
      },
      signal: controller.signal,
    });
    expect(stop).toEqual({ kind: "aborted" });
    expect(run.nextIndex).toBe(0);
  });

  it("leaves a stuck row out and goes on from the next", () => {
    const run = createCustomerRun(rowsOf(3), "server");
    skipStuckRow(run);
    expect(run.nextIndex).toBe(1);
    expect([...run.skipped]).toEqual([2]);
  });
});

describe("AC-CD1-8: the pace keeps the quota of the sales", () => {
  it("never sends two rows closer than the interval of the import of products, so 500 rows stay under 9 calls in any minute", async () => {
    const run = createCustomerRun(rowsOf(500), "server");
    const clock = fakeClock();
    const sentAt: number[] = [];
    const stop = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: () => {
        sentAt.push(clock.now());
        return Promise.resolve({ kind: "created" });
      },
    });
    expect(stop).toEqual({ kind: "done" });
    expect(sentAt).toHaveLength(500);
    for (let index = 1; index < sentAt.length; index += 1) {
      expect(
        (sentAt[index] ?? 0) - (sentAt[index - 1] ?? 0)
      ).toBeGreaterThanOrEqual(IMPORT_CALL_INTERVAL_MS);
    }
    let busiestMinute = 0;
    for (const from of sentAt) {
      const inWindow = sentAt.filter(
        (at) => at >= from && at < from + 60_000
      ).length;
      busiestMinute = Math.max(busiestMinute, inWindow);
    }
    expect(busiestMinute).toBeLessThanOrEqual(9);
  });

  it("spaces the row sent again after a failure by the same interval", async () => {
    const run = createCustomerRun(rowsOf(1), "server");
    const clock = fakeClock();
    const sentAt: number[] = [];
    await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: () => {
        sentAt.push(clock.now());
        return sentAt.length < 3
          ? Promise.reject(new RpcFailure("GATEWAY_TIMEOUT"))
          : Promise.resolve({ kind: "created" });
      },
    });
    expect(sentAt).toHaveLength(3);
    expect((sentAt[1] ?? 0) - (sentAt[0] ?? 0)).toBeGreaterThanOrEqual(
      IMPORT_CALL_INTERVAL_MS
    );
    expect((sentAt[2] ?? 0) - (sentAt[1] ?? 0)).toBeGreaterThanOrEqual(
      IMPORT_CALL_INTERVAL_MS
    );
  });
});

describe("AC-CD1-5: nothing about the person goes to a log", () => {
  const spies = ["debug", "error", "info", "log", "warn"] as const;
  beforeEach(() => {
    for (const method of spies) {
      vi.spyOn(console, method).mockImplementation(() => undefined);
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function loggedText(): string {
    return spies
      .flatMap((method) => vi.mocked(console[method]).mock.calls)
      .map((call) => JSON.stringify(call))
      .join("\n");
  }

  it("forces an error (even one whose text echoes the row) and finds no name, phone or e-mail in the console or in what the screen is told", async () => {
    const run = createCustomerRun(
      [
        {
          profile: { email: EMAIL, name: NAME, notes: null, phone: PHONE },
          rowNumber: 2,
          source: { email: EMAIL, name: NAME, notes: "", phone: PHONE },
        },
      ],
      "server"
    );
    orpc.create.mockRejectedValue(
      new RpcFailure(
        "INTERNAL_SERVER_ERROR",
        `falha com ${NAME} ${PHONE} ${EMAIL}`
      )
    );
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: serverSender(ORGANIZATION),
    });
    expect(stop.kind).toBe("interrupted");
    const step = stepAfter(stop, null, false);
    for (const secret of [NAME, PHONE, EMAIL]) {
      expect(loggedText()).not.toContain(secret);
      expect(JSON.stringify(step)).not.toContain(secret);
      expect(JSON.stringify([...run.results.entries()])).not.toContain(secret);
    }
  });

  it("sends the server only the fields of the form and the store, never the file or the cells as they came", async () => {
    orpc.create.mockResolvedValue({});
    const run = createCustomerRun(
      [
        {
          profile: { email: null, name: "Ana", notes: "n", phone: "1" },
          rowNumber: 2,
          source: { email: "", name: "  Ana  ", notes: "n", phone: "1" },
        },
      ],
      "server"
    );
    await serverSender(ORGANIZATION)(run.rows[0] as never, 0, undefined);
    expect(orpc.create).toHaveBeenCalledTimes(1);
    expect(orpc.create.mock.calls[0]?.[0]).toEqual({
      email: null,
      name: "Ana",
      notes: "n",
      organizationId: ORGANIZATION,
      phone: "1",
    });
  });
});

describe("the form's way of saving without the runtime", () => {
  beforeEach(() => {
    orpc.create.mockReset();
    orpc.findPossibleDuplicates.mockReset();
  });

  it("creates at the first send without asking", async () => {
    orpc.create.mockResolvedValue({});
    const [row] = createCustomerRun(rowsOf(1), "server").rows;
    expect(
      await serverSender(ORGANIZATION)(row as never, 0, undefined)
    ).toEqual({ kind: "created" });
    expect(orpc.findPossibleDuplicates).not.toHaveBeenCalled();
  });

  it("asks the store before a send begun again: a customer with the same phone or e-mail is the one the lost answer made, and nothing is created twice", async () => {
    orpc.findPossibleDuplicates.mockResolvedValue({ matches: [{}] });
    const [row] = createCustomerRun(rowsOf(1), "server").rows;
    expect(
      await serverSender(ORGANIZATION)(row as never, 1, undefined)
    ).toEqual({ kind: "repeated" });
    expect(orpc.create).not.toHaveBeenCalled();
    expect(orpc.findPossibleDuplicates.mock.calls[0]?.[0]).toEqual({
      email: row?.profile.email,
      organizationId: ORGANIZATION,
      phone: row?.profile.phone,
    });
  });

  it("creates when the store does not have it yet", async () => {
    orpc.findPossibleDuplicates.mockResolvedValue({ matches: [] });
    orpc.create.mockResolvedValue({});
    const [row] = createCustomerRun(rowsOf(1), "server").rows;
    expect(
      await serverSender(ORGANIZATION)(row as never, 2, undefined)
    ).toEqual({ kind: "created" });
    expect(orpc.create).toHaveBeenCalledTimes(1);
  });

  it("a customer someone else made with the same phone between the preview and the resend is 'repeated', never 'created'", async () => {
    orpc.findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: { id: "someone-elses" }, matchedBy: "phone" }],
    });
    const [row] = createCustomerRun(rowsOf(1), "server").rows;
    expect(
      await serverSender(ORGANIZATION)(row as never, 1, undefined)
    ).toEqual({ kind: "repeated" });
    expect(orpc.create).not.toHaveBeenCalled();
  });

  it("AC-CD1-3: a connection that drops in the middle, and 'continuar', create each customer once", async () => {
    const store = new Map<string, string>();
    orpc.create.mockImplementation((input: { name: string; phone: string }) => {
      store.set(input.phone, input.name);
      if (store.size === 2 && !lost.done) {
        lost.done = true;
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      return Promise.resolve({});
    });
    const lost = { done: false };
    orpc.findPossibleDuplicates.mockImplementation((input: { phone: string }) =>
      Promise.resolve({ matches: store.has(input.phone) ? [{}] : [] })
    );
    const run = createCustomerRun(rowsOf(3), "server");
    const clock = fakeClock();
    const stop = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: serverSender(ORGANIZATION),
    });
    expect(stop).toEqual({ kind: "done" });
    expect(store.size).toBe(3);
    expect(orpc.create).toHaveBeenCalledTimes(3);
    expect(run.results.get(3)).toEqual({ kind: "repeated" });
  });
});

describe("the form's way of saving with the runtime", () => {
  const key = { id: "k1", secret: "s".repeat(40) };
  const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
  const now = new Date("2026-10-14T12:30:00.000Z");
  const uuid = (n: number) =>
    `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

  async function setup() {
    const lease = await signOfflineLease(
      buildOfflineLeaseClaims({
        capabilities: ["customer:update"],
        deviceId,
        epoch: 0,
        expiresAt: new Date(now.getTime() + 24 * 3_600_000),
        grantId: uuid(900),
        issuedAt: new Date(now.getTime() - 3_600_000),
        organizationId: ORGANIZATION,
        userId: "user-1",
      }),
      key
    );
    const outbox = new Outbox({
      deviceId,
      now: () => now,
      organizationId: ORGANIZATION,
      storage: new MemoryOutboxStorage(),
      userId: "user-1",
    });
    const writer = new FakeWriter();
    const server = new FakeCustomerServer();
    const runtime = {
      context: () => ({
        deviceId,
        lease,
        organizationId: ORGANIZATION,
        outbox,
        writer,
      }),
      syncNow: async () => {
        await syncOutbox({ outbox, push: server.push });
      },
    } as unknown as OfflineRuntime;
    return { outbox, runtime, server, writer };
  }

  function runOf(count: number): CustomerImportRun {
    const counter = { next: 0 };
    const nextId = (base: number) => {
      counter.next += 1;
      return uuid(base + counter.next);
    };
    return createCustomerRun(
      rowsOf(count),
      "device",
      () => nextId(100),
      () => nextId(300)
    );
  }

  it("queues each row with its own IDs, sends it, and counts it as created once the command left the queue", async () => {
    const { outbox, runtime, server } = await setup();
    const run = runOf(3);
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: deviceSender(runtime, ORGANIZATION),
    });
    expect(stop).toEqual({ kind: "done" });
    expect(server.customers.size).toBe(3);
    expect(server.executions).toBe(3);
    expect((await outbox.snapshot()).commands).toEqual([]);
    expect([...server.customers.keys()].sort()).toEqual(
      run.rows.map((row) => row.customerId).sort()
    );
  });

  it("AC-CD1-3: an answer lost on the way is sent again with the same command ID, the server replays it, and the customer exists once", async () => {
    const { runtime, server, writer } = await setup();
    server.lostResponses = 1;
    const run = runOf(2);
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: deviceSender(runtime, ORGANIZATION),
    });
    expect(stop).toEqual({ kind: "done" });
    expect(server.customers.size).toBe(2);
    expect(server.executions).toBe(2);
    expect(writer.data.customers.size).toBe(2);
    expect(run.attempts.get(2)).toBe(2);
  });

  it("keeps the command in the queue when the run stops with no answer, and 'continuar' sends it with the same ID, never a second customer", async () => {
    const { outbox, runtime, server } = await setup();
    server.lostResponses = 3;
    const run = runOf(1);
    const clock = fakeClock();
    const first = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: deviceSender(runtime, ORGANIZATION),
    });
    expect(first.kind).toBe("interrupted");
    expect(
      (await outbox.snapshot()).commands.map((command) => command.commandId)
    ).toEqual([run.rows[0]?.commandId]);
    const second = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: deviceSender(runtime, ORGANIZATION),
    });
    expect(second).toEqual({ kind: "done" });
    expect(server.customers.size).toBe(1);
    expect(server.executions).toBe(1);
  });

  it("a command already in the queue is not queued nor written again: the row the device holds (already replaced by the server's) stays as it is", async () => {
    const { outbox, runtime, server, writer } = await setup();
    server.lostResponses = 3;
    const run = runOf(1);
    const clock = fakeClock();
    const first = await runCustomerImport(run, {
      ...clock,
      retryAfterMs: () => null,
      send: deviceSender(runtime, ORGANIZATION),
    });
    expect(first.kind).toBe("interrupted");
    expect((await outbox.snapshot()).commands).toHaveLength(1);
    const customerId = run.rows[0]?.customerId as string;
    const confirmed = {
      ...(writer.data.customers.get(customerId) as LocalCustomerReadModel),
      version: 4,
    };
    await writer.upsert("customers", [confirmed]);
    const upsert = vi.spyOn(writer, "upsert");
    server.lostResponses = 0;
    expect(
      await deviceSender(runtime, ORGANIZATION)(
        run.rows[0] as never,
        3,
        undefined
      )
    ).toEqual({ kind: "created" });
    expect(upsert).not.toHaveBeenCalled();
    expect(writer.data.customers.get(customerId)).toEqual(confirmed);
    expect(server.executions).toBe(1);
    expect((await outbox.snapshot()).commands).toEqual([]);
  });

  it("a command in the queue whose local row is missing gets the row written again, without a second command", async () => {
    const { outbox, runtime, server, writer } = await setup();
    server.lostResponses = 3;
    const run = runOf(1);
    const first = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: deviceSender(runtime, ORGANIZATION),
    });
    expect(first.kind).toBe("interrupted");
    const customerId = run.rows[0]?.customerId as string;
    await writer.remove("customers", [customerId]);
    server.lostResponses = 0;
    expect(
      await deviceSender(runtime, ORGANIZATION)(
        run.rows[0] as never,
        3,
        undefined
      )
    ).toEqual({ kind: "created" });
    expect(writer.data.customers.has(customerId)).toBe(true);
    expect(server.executions).toBe(1);
    expect((await outbox.snapshot()).commands).toEqual([]);
  });

  it("a row the server rejects is refused with its code and leaves nothing in the queue or on the device, and the next row still goes", async () => {
    const { outbox, runtime, server, writer } = await setup();
    server.rejectCode = "customer_refused";
    const run = runOf(1);
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: deviceSender(runtime, ORGANIZATION),
    });
    expect(stop).toEqual({ kind: "done" });
    expect(run.results.get(2)).toEqual({
      code: "customer_refused",
      kind: "refused",
    });
    expect((await outbox.snapshot()).commands).toEqual([]);
    expect(writer.data.customers.size).toBe(0);
    server.rejectCode = null;
    const next = createCustomerRun(rowsOf(1), "device");
    await runCustomerImport(next, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: deviceSender(runtime, ORGANIZATION),
    });
    expect(server.customers.size).toBe(1);
  });

  it("does not queue anything when the runtime belongs to another store", async () => {
    const { outbox, runtime } = await setup();
    const run = runOf(1);
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: deviceSender(runtime, "outra-loja"),
    });
    expect(stop.kind).toBe("interrupted");
    expect((await outbox.snapshot()).commands).toEqual([]);
  });

  it("does not fall back to the form's path when the runtime is gone: the run pauses and the queue is untouched", async () => {
    const { outbox } = await setup();
    const run = runOf(1);
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: deviceSender(null, ORGANIZATION),
    });
    expect(stop.kind).toBe("interrupted");
    expect(orpc.create).not.toHaveBeenCalled();
    expect((await outbox.snapshot()).commands).toEqual([]);
  });

  it("stops for good when the server says the device may no longer create customers, instead of queueing the rows after it", async () => {
    const { runtime, server } = await setup();
    server.rejectCode = "capability_not_in_lease";
    const run = runOf(3);
    const stop = await runCustomerImport(run, {
      ...fakeClock(),
      retryAfterMs: () => null,
      send: deviceSender(runtime, ORGANIZATION),
    });
    expect(stop.kind).toBe("refused");
    expect(run.nextIndex).toBe(0);
  });
});
