import type {
  PushCommandReadModel,
  SyncChangeReadModel,
} from "@polaris/contracts";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it, vi } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import type { BootstrapSource, LocalSyncMeta, LocalWriter } from "./bootstrap";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import { type PushFunction, syncOutbox } from "./sync-runner";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const queuedAt = new Date(issuedAt.getTime() + 3_600_000);
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function queue(count: number) {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(issuedAt.getTime() + 72 * 3_600_000),
      grantId: uuid(900),
      issuedAt,
      organizationId,
      userId,
    }),
    key
  );
  const outbox = new Outbox({
    deviceId,
    now: () => queuedAt,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId,
  });
  for (let n = 1; n <= count; n += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: queued in order
    await outbox.enqueue({
      baseVersion: null,
      commandId: uuid(n),
      deviceId,
      lease,
      organizationId,
      payload: { note: "x" },
      type: "sale.confirm",
    });
  }
  return outbox;
}

function answerEach(
  status: "accepted" | "rejected",
  code: string | null
): PushFunction {
  return (input) =>
    Promise.resolve({
      results: input.commands.map((command: PushCommandReadModel) => ({
        code,
        commandId: command.commandId,
        replayed: false,
        result: null,
        status,
      })),
    });
}

describe("the size of a batch when the caller does not choose one", () => {
  it("sends 20 commands per request", async () => {
    const outbox = await queue(25);
    const push = vi.fn(answerEach("accepted", null));

    const summary = await syncOutbox({ outbox, push });

    expect(push.mock.calls.map(([input]) => input.commands.length)).toEqual([
      20, 5,
    ]);
    expect(summary).toMatchObject({ accepted: 25, requests: 2 });
  });
});

describe("a refusal that comes without a code", () => {
  it("keeps the command in the queue under the generic code `rejected`", async () => {
    const outbox = await queue(1);

    const summary = await syncOutbox({
      outbox,
      push: answerEach("rejected", null),
    });

    expect(summary.rejected).toBe(1);
    expect(summary.blockedBy?.rejection?.code).toBe("rejected");
  });
});

describe("the catch-up after an accepted command", () => {
  it("stamps the local meta with the clock the caller handed in", async () => {
    const outbox = await queue(1);
    const meta: LocalSyncMeta = {
      bootstrappedAt: "2026-10-01T09:00:00.000Z",
      cursor: "7",
      status: "ready",
      updatedAt: "2026-10-01T09:00:00.000Z",
      version: 1,
    };
    const written: LocalSyncMeta[] = [];
    const source = {
      pull: (cursor: string) =>
        Promise.resolve({
          changes: [] as SyncChangeReadModel[],
          hasMore: false,
          nextCursor: cursor,
        }),
    } as unknown as BootstrapSource;
    const writer = {
      readMeta: () => Promise.resolve(meta),
      writeMeta: (next: LocalSyncMeta) => {
        written.push(next);
        return Promise.resolve();
      },
    } as unknown as LocalWriter;
    const clock = new Date("2026-10-20T08:30:00.000Z");

    await syncOutbox({
      now: () => clock,
      outbox,
      pull: { source, writer },
      push: answerEach("accepted", null),
    });

    expect(written.map((m) => m.updatedAt)).toEqual([clock.toISOString()]);
  });
});
