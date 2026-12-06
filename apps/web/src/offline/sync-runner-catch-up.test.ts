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
const now = new Date(issuedAt.getTime() + 3_600_000);
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function setup(count: number, type = "sale.confirm") {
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
    now: () => now,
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
      type,
    });
  }
  return outbox;
}

const answer =
  (status: "accepted" | "not_processed", only?: number): PushFunction =>
  (input) =>
    Promise.resolve({
      results: input.commands
        .slice(0, only)
        .map((command: PushCommandReadModel) => ({
          code: null,
          commandId: command.commandId,
          replayed: false,
          result: null,
          status,
        })),
    });

const readyMeta = (status: LocalSyncMeta["status"]): LocalSyncMeta => ({
  bootstrappedAt: "2026-10-01T09:00:00.000Z",
  cursor: "7",
  status,
  updatedAt: "2026-10-01T09:00:00.000Z",
  version: 1,
});

/** A local store whose meta is `meta`; `pulled` records the cursors the catch-up asked for. */
function localStore(meta: LocalSyncMeta) {
  const pulled: string[] = [];
  const readMeta = vi.fn(() => Promise.resolve(meta));
  const source = {
    pull: (cursor: string) => {
      pulled.push(cursor);
      return Promise.resolve({
        changes: [] as SyncChangeReadModel[],
        hasMore: false,
        nextCursor: cursor,
      });
    },
  } as unknown as BootstrapSource;
  const writer = {
    readMeta,
    writeMeta: () => Promise.resolve(),
  } as unknown as LocalWriter;
  return { pull: { source, writer }, pulled, readMeta };
}

describe("what the run does with the interrupted commands", () => {
  it("returns them to waiting first, unless the caller says it already did", async () => {
    const outbox = await setup(1);
    const recover = vi.spyOn(outbox, "recoverInterrupted");

    await syncOutbox({ outbox, push: answer("accepted") });
    expect(recover).toHaveBeenCalledTimes(1);

    await syncOutbox({ outbox, push: answer("accepted"), recover: false });
    expect(recover).toHaveBeenCalledTimes(1);
  });
});

describe("a server answer that skips one of the commands sent", () => {
  it("puts the whole batch back to waiting and throws, accepting none", async () => {
    const outbox = await setup(2);

    await expect(
      syncOutbox({ outbox, push: answer("accepted", 1) })
    ).rejects.toMatchObject({ name: "SyncResponseMismatchError" });

    expect(await outbox.snapshot()).toMatchObject({
      pending: 2,
      rejected: 0,
      sending: 0,
    });
  });
});

describe("the catch-up after the commands are sent", () => {
  it("pulls from the saved cursor of a ready store once a command is accepted", async () => {
    const outbox = await setup(1);
    const store = localStore(readyMeta("ready"));

    await syncOutbox({ outbox, pull: store.pull, push: answer("accepted") });

    expect(store.pulled).toEqual(["7"]);
  });

  it("does not pull into a store whose first snapshot is still in progress", async () => {
    const outbox = await setup(1);
    const store = localStore(readyMeta("bootstrapping"));

    await syncOutbox({ outbox, pull: store.pull, push: answer("accepted") });

    expect(store.readMeta).toHaveBeenCalled();
    expect(store.pulled).toEqual([]);
  });

  it("pulls after dropping a customer edit left refused by an earlier version, without pushing it", async () => {
    const outbox = await setup(1, "customer.update");
    await outbox.markSending(uuid(1));
    await outbox.reject(uuid(1), "customer_anonymized");
    const store = localStore(readyMeta("ready"));
    const push = vi.fn(answer("not_processed"));

    const summary = await syncOutbox({ outbox, pull: store.pull, push });

    expect(push).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ accepted: 0, discarded: 1 });
    expect(await outbox.snapshot()).toMatchObject({ pending: 0, rejected: 0 });
    expect(store.pulled).toEqual(["7"]);
  });

  it("pulls after the server refuses a sent customer edit for anonymization in the batch, with nothing accepted", async () => {
    const outbox = await setup(1, "customer.update");
    const store = localStore(readyMeta("ready"));
    const push: PushFunction = (input) =>
      Promise.resolve({
        results: input.commands.map((command: PushCommandReadModel) => ({
          code: "customer_anonymized",
          commandId: command.commandId,
          replayed: false,
          result: null,
          status: "rejected" as const,
        })),
      });

    const pushed = vi.fn(push);

    const summary = await syncOutbox({
      outbox,
      pull: store.pull,
      push: pushed,
    });

    expect(pushed).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ accepted: 0, discarded: 1, rejected: 0 });
    expect(await outbox.snapshot()).toMatchObject({ pending: 0, rejected: 0 });
    expect(store.pulled).toEqual(["7"]);
  });

  it("does not even look at the local store when nothing was accepted or dropped", async () => {
    const outbox = await setup(1);
    const store = localStore(readyMeta("ready"));

    await syncOutbox({
      outbox,
      pull: store.pull,
      push: answer("not_processed"),
    });

    expect(store.pulled).toEqual([]);
    expect(store.readMeta).not.toHaveBeenCalled();
  });
});
