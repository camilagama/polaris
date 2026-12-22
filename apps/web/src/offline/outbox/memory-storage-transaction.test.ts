import { describe, expect, it } from "vitest";
import type { OutboxCommand } from "./command";
import { MemoryOutboxStorage } from "./memory-storage";

function command(n: number, overrides: Partial<OutboxCommand> = {}) {
  return {
    attempts: 0,
    baseVersion: null,
    commandId: `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`,
    createdAt: "2026-10-14T12:00:00.000Z",
    deviceId: "0199c2d0-0000-7000-8000-0000000000d1",
    lastAttemptAt: null,
    lease: "lease",
    organizationId: "org-1",
    payload: {},
    rejection: null,
    seq: n,
    status: "pending",
    type: "sale.confirm",
    ...overrides,
  } satisfies OutboxCommand;
}

describe("MemoryOutboxStorage: inside one transaction", () => {
  it("reads its own writes through get and all, before anything is committed", async () => {
    const storage = new MemoryOutboxStorage();
    const kept = command(1);
    const added = command(2);
    await storage.transaction((tx) => tx.put(kept));

    const seen = await storage.transaction(async (tx) => {
      await tx.put(added);
      await tx.delete(kept.commandId);
      return {
        added: await tx.get(added.commandId),
        all: await tx.all(),
        kept: await tx.get(kept.commandId),
      };
    });

    expect(seen.all).toEqual([added]);
    expect(seen.added).toEqual(added);
    expect(seen.kept).toBeUndefined();
  });

  it("sees an update it just made, not the stored copy", async () => {
    const storage = new MemoryOutboxStorage();
    const queued = command(1);
    await storage.transaction((tx) => tx.put(queued));

    const seen = await storage.transaction(async (tx) => {
      await tx.put({ ...queued, status: "sending" });
      return await tx.get(queued.commandId);
    });

    expect(seen?.status).toBe("sending");
  });
});

describe("MemoryOutboxStorage: transactions started together", () => {
  it("run one after the other, so none loses another's writes or reuses its seq", async () => {
    const storage = new MemoryOutboxStorage();
    const enqueue = (n: number) =>
      storage.transaction(async (tx) => {
        const seq = await tx.nextSeq();
        await Promise.resolve();
        await tx.put(command(n, { seq }));
        return seq;
      });

    const seqs = await Promise.all([enqueue(1), enqueue(2), enqueue(3)]);
    const stored = await storage.transaction((tx) => tx.all());

    expect(seqs).toEqual([1, 2, 3]);
    expect(stored.map((item) => item.seq)).toEqual([1, 2, 3]);
  });

  it("lets the second one see what the first committed", async () => {
    const storage = new MemoryOutboxStorage();
    const first = storage.transaction((tx) => tx.put(command(1)));
    const second = storage.transaction((tx) => tx.all());

    await first;

    expect((await second).map((item) => item.seq)).toEqual([1]);
  });
});
