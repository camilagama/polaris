import { describe, expect, it, vi } from "vitest";
import {
  attemptLogout,
  discardAndLogout,
  LogoutDiscardNotConfirmedError,
  type LogoutWorkspace,
} from "./logout-guard";
import type { Outbox, OutboxSnapshot } from "./outbox/outbox";

function snapshotOf(counts: {
  pending: number;
  rejected?: number;
  sending?: number;
  total: number;
}): OutboxSnapshot {
  return {
    blockedBy: null,
    commands: Array.from({ length: counts.total }, (_, index) => ({
      commandId: `c-${index}`,
      status: "pending",
      type: "sale.confirm",
    })) as unknown as OutboxSnapshot["commands"],
    pending: counts.pending,
    rejected: counts.rejected ?? 0,
    sending: counts.sending ?? 0,
  };
}

function fakeWorkspace(
  label: string,
  snapshot: OutboxSnapshot,
  overrides: Partial<LogoutWorkspace> = {}
) {
  const release = vi.fn();
  const purge = vi.fn(() => Promise.resolve());
  const value: LogoutWorkspace = {
    label,
    outbox: { snapshot: () => Promise.resolve(snapshot) } as unknown as Outbox,
    purge,
    release,
    trySync: () => Promise.resolve(),
    ...overrides,
  };
  return { purge, release, value };
}

const EMPTY = snapshotOf({ pending: 0, total: 0 });

describe("freeing what was opened to inspect each workspace", () => {
  it("frees every workspace, not only the first, when the logout is ready", async () => {
    const first = fakeWorkspace("Loja 1", EMPTY);
    const second = fakeWorkspace("Loja 2", EMPTY);
    const third = fakeWorkspace("Loja 3", EMPTY);

    await attemptLogout([first.value, second.value, third.value]);

    expect(first.release).toHaveBeenCalledTimes(1);
    expect(second.release).toHaveBeenCalledTimes(1);
    expect(third.release).toHaveBeenCalledTimes(1);
  });

  it("frees every workspace when the person did not confirm the discard", async () => {
    const first = fakeWorkspace("Loja 1", EMPTY);
    const second = fakeWorkspace("Loja 2", EMPTY);

    await expect(
      discardAndLogout([first.value, second.value], { confirmed: false })
    ).rejects.toBeInstanceOf(LogoutDiscardNotConfirmedError);

    expect(first.release).toHaveBeenCalledTimes(1);
    expect(second.release).toHaveBeenCalledTimes(1);
    expect(first.purge).not.toHaveBeenCalled();
    expect(second.purge).not.toHaveBeenCalled();
  });
});

describe("a blocked logout whose scrub fails", () => {
  it("still reports the block and still tries to scrub the other workspaces", async () => {
    const scrubbed = vi.fn(() => Promise.resolve());
    const queued = fakeWorkspace(
      "Loja 1",
      snapshotOf({ pending: 1, total: 1 }),
      { scrub: () => Promise.reject(new Error("opfs_locked")) }
    );
    const other = fakeWorkspace("Loja 2", EMPTY, { scrub: scrubbed });

    const outcome = await attemptLogout([queued.value, other.value]);

    expect(outcome).toMatchObject({
      blocked: [{ label: "Loja 1", pending: 1, total: 1 }],
      status: "blocked",
    });
    expect(scrubbed).toHaveBeenCalledTimes(1);
    expect(queued.purge).not.toHaveBeenCalled();
    expect(other.purge).not.toHaveBeenCalled();
  });
});

describe("how many commands a discard reports", () => {
  it("counts every queued command, including the ones sending or rejected", async () => {
    const mixed = fakeWorkspace(
      "Loja 1",
      snapshotOf({ pending: 1, rejected: 1, sending: 1, total: 3 })
    );
    const plain = fakeWorkspace("Loja 2", snapshotOf({ pending: 2, total: 2 }));

    const outcome = await discardAndLogout([mixed.value, plain.value], {
      confirmed: true,
    });

    expect(outcome).toEqual({ discarded: 5, status: "ready" });
    expect(mixed.purge).toHaveBeenCalledWith({ discardPending: true });
  });
});
