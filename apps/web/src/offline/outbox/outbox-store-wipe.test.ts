import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalNamespace } from "../namespace";

const clearOutboxDatabase = vi.hoisted(() => vi.fn());
const wipeThumbnails = vi.hoisted(() => vi.fn());

vi.mock("./indexeddb-storage", () => ({
  clearOutboxDatabase,
  IndexedDbOutboxStorage: { open: vi.fn() },
  outboxDatabaseName: (key: string) => `polaris-outbox-${key}`,
}));
vi.mock("../thumbnail-store", () => ({ wipeThumbnails }));

import { wipeOutboxStore } from "./outbox-store";

const NAMESPACE: LocalNamespace = {
  coordinatorName: "coordinator",
  databaseFile: "database.sqlite3",
  key: "key",
  organizationId: "org",
  userId: "user",
};

/** The IndexedDB side: `allow` sees the number of queued commands, as it does inside the real transaction. */
function queuedCommands(count: number) {
  clearOutboxDatabase.mockImplementation(
    (_name: string, allow: (pending: number) => void) => {
      allow(count);
      return Promise.resolve(count);
    }
  );
}

describe("wipeOutboxStore", () => {
  beforeEach(() => {
    clearOutboxDatabase.mockReset();
    wipeThumbnails.mockReset();
    wipeThumbnails.mockResolvedValue(undefined);
  });

  it("empties a queue with nothing in it without the person choosing to discard anything", async () => {
    queuedCommands(0);

    await expect(
      wipeOutboxStore(NAMESPACE, { discardPending: false })
    ).resolves.toEqual({ discarded: 0 });
    expect(clearOutboxDatabase).toHaveBeenCalledWith(
      "polaris-outbox-key",
      expect.any(Function)
    );
    expect(wipeThumbnails).toHaveBeenCalledWith("key");
  });

  it("refuses to drop queued commands the person did not choose to discard, and keeps the thumbnails", async () => {
    queuedCommands(3);

    await expect(
      wipeOutboxStore(NAMESPACE, { discardPending: false })
    ).rejects.toMatchObject({ name: "PendingCommandsError", pending: 3 });
    expect(wipeThumbnails).not.toHaveBeenCalled();
  });

  it("drops the queued commands once the person chose to discard them, and says how many went", async () => {
    queuedCommands(3);

    await expect(
      wipeOutboxStore(NAMESPACE, { discardPending: true })
    ).resolves.toEqual({ discarded: 3 });
    expect(wipeThumbnails).toHaveBeenCalledWith("key");
  });

  it("does not report the queue as not emptied when the thumbnails database will not go", async () => {
    queuedCommands(0);
    wipeThumbnails.mockRejectedValue(new Error("blocked"));

    await expect(
      wipeOutboxStore(NAMESPACE, { discardPending: false })
    ).resolves.toEqual({ discarded: 0 });
    expect(wipeThumbnails).toHaveBeenCalledWith("key");
  });
});
