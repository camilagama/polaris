import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalNamespace } from "./namespace";

const wipeLocalStore = vi.hoisted(() => vi.fn());
const wipeOutboxStore = vi.hoisted(() => vi.fn());
const wipeThumbnails = vi.hoisted(() => vi.fn());

vi.mock("./local-store", () => ({ wipeLocalStore }));
vi.mock("./outbox/outbox-store", () => ({ wipeOutboxStore }));
vi.mock("./thumbnail-store", () => ({ wipeThumbnails }));

import { purgeNamespace, wipeNamespaceCollections } from "./logout-purge";

const NAMESPACE: LocalNamespace = {
  coordinatorName: "coordinator",
  databaseFile: "database.sqlite",
  key: "namespace-key",
  organizationId: "org",
  userId: "user",
};

function deferred() {
  let settle: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

describe("purging one namespace", () => {
  beforeEach(() => {
    wipeLocalStore.mockReset().mockResolvedValue({ removedFiles: 1 });
    wipeOutboxStore.mockReset().mockResolvedValue(undefined);
    wipeThumbnails.mockReset().mockResolvedValue(undefined);
  });

  it.each([{ discardPending: false }, { discardPending: true }])(
    "hands the outbox the choice as made: %o",
    async (options) => {
      await purgeNamespace(NAMESPACE, options);

      expect(wipeOutboxStore).toHaveBeenCalledTimes(1);
      expect(wipeOutboxStore).toHaveBeenCalledWith(NAMESPACE, options);
    }
  );

  it("wipes the collections and the thumbnails after the outbox", async () => {
    await purgeNamespace(NAMESPACE, { discardPending: false });

    expect(wipeLocalStore).toHaveBeenCalledWith(NAMESPACE);
    expect(wipeThumbnails).toHaveBeenCalledWith("namespace-key");
  });

  it("leaves the collections in place when the outbox refuses to drop its queue", async () => {
    const refusal = new Error("pending_commands");
    wipeOutboxStore.mockRejectedValue(refusal);

    await expect(
      purgeNamespace(NAMESPACE, { discardPending: false })
    ).rejects.toBe(refusal);

    expect(wipeLocalStore).not.toHaveBeenCalled();
    expect(wipeThumbnails).not.toHaveBeenCalled();
  });
});

describe("dropping the copy without its queue", () => {
  beforeEach(() => {
    wipeLocalStore.mockReset().mockResolvedValue({ removedFiles: 1 });
    wipeOutboxStore.mockReset().mockResolvedValue(undefined);
    wipeThumbnails.mockReset().mockResolvedValue(undefined);
  });

  it("never touches the outbox", async () => {
    await wipeNamespaceCollections(NAMESPACE);

    expect(wipeLocalStore).toHaveBeenCalledWith(NAMESPACE);
    expect(wipeThumbnails).toHaveBeenCalledWith("namespace-key");
    expect(wipeOutboxStore).not.toHaveBeenCalled();
  });

  it("still wipes the collections when the thumbnails will not go, and then says so", async () => {
    const failure = new Error("thumbnails_locked");
    wipeThumbnails.mockRejectedValue(failure);

    await expect(wipeNamespaceCollections(NAMESPACE)).rejects.toBe(failure);

    expect(wipeLocalStore).toHaveBeenCalledTimes(1);
  });

  it("still wipes the thumbnails when the collections will not go, and then says so", async () => {
    const failure = new Error("opfs_locked");
    wipeLocalStore.mockRejectedValue(failure);

    await expect(wipeNamespaceCollections(NAMESPACE)).rejects.toBe(failure);

    expect(wipeThumbnails).toHaveBeenCalledTimes(1);
  });

  it("reports a failure only after both wipes settled", async () => {
    const slowThumbnails = deferred();
    wipeLocalStore.mockRejectedValue(new Error("opfs_locked"));
    wipeThumbnails.mockReturnValue(slowThumbnails.promise);
    let outcome = "pending";

    const run = wipeNamespaceCollections(NAMESPACE).catch(() => {
      outcome = "rejected";
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(outcome).toBe("pending");

    slowThumbnails.settle();
    await run;
    expect(outcome).toBe("rejected");
  });
});
