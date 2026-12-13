import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalNamespace } from "../namespace";

const openOutboxStore = vi.hoisted(() => vi.fn());
const openLocalStore = vi.hoisted(() => vi.fn());

vi.mock("../outbox/outbox-store", () => ({ openOutboxStore }));
vi.mock("../local-store", () => ({ openLocalStore }));

import { openRuntimeStores } from "./runtime-stores";

const NAMESPACE: LocalNamespace = {
  coordinatorName: "coordinator",
  databaseFile: "database.sqlite3",
  key: "key",
  organizationId: "org",
  userId: "user",
};
const DEVICE_ID = "device";

function fakeOutboxStore() {
  return { close: vi.fn(), outbox: { name: "outbox" } };
}

function fakeLocalStore() {
  return {
    close: vi.fn().mockResolvedValue(undefined),
    writer: { name: "writer" },
  };
}

describe("openRuntimeStores", () => {
  beforeEach(() => {
    openOutboxStore.mockReset();
    openLocalStore.mockReset();
  });

  it("returns the outbox and the writer of the two stores, and closes both on close", async () => {
    const outboxStore = fakeOutboxStore();
    const localStore = fakeLocalStore();
    openOutboxStore.mockResolvedValue(outboxStore);
    openLocalStore.mockResolvedValue(localStore);

    const stores = await openRuntimeStores(NAMESPACE, DEVICE_ID);

    expect(openOutboxStore).toHaveBeenCalledWith(NAMESPACE, DEVICE_ID);
    expect(openLocalStore).toHaveBeenCalledWith(NAMESPACE);
    expect(stores.outbox).toBe(outboxStore.outbox);
    expect(stores.writer).toBe(localStore.writer);
    expect(outboxStore.close).not.toHaveBeenCalled();

    await stores.close();

    expect(outboxStore.close).toHaveBeenCalledTimes(1);
    expect(localStore.close).toHaveBeenCalledTimes(1);
  });

  it("only finishes close once the local store has finished closing", async () => {
    let finishLocalClose: () => void = () => undefined;
    const outboxStore = fakeOutboxStore();
    const localStore = {
      close: vi.fn().mockReturnValue(
        new Promise<void>((resolve) => {
          finishLocalClose = resolve;
        })
      ),
      writer: { name: "writer" },
    };
    openOutboxStore.mockResolvedValue(outboxStore);
    openLocalStore.mockResolvedValue(localStore);
    const stores = await openRuntimeStores(NAMESPACE, DEVICE_ID);

    let closed = false;
    const closing = (async () => {
      await stores.close();
      closed = true;
    })();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(localStore.close).toHaveBeenCalledTimes(1);
    expect(closed).toBe(false);

    finishLocalClose();
    await closing;

    expect(closed).toBe(true);
  });

  it("closes the outbox before rethrowing when the local store fails to open", async () => {
    const outboxStore = fakeOutboxStore();
    openOutboxStore.mockResolvedValue(outboxStore);
    openLocalStore.mockRejectedValue(new Error("opfs"));

    await expect(openRuntimeStores(NAMESPACE, DEVICE_ID)).rejects.toThrow(
      "opfs"
    );

    expect(outboxStore.close).toHaveBeenCalledTimes(1);
  });

  it("does not open the local store when the outbox fails to open", async () => {
    openOutboxStore.mockRejectedValue(new Error("indexeddb"));

    await expect(openRuntimeStores(NAMESPACE, DEVICE_ID)).rejects.toThrow(
      "indexeddb"
    );

    expect(openLocalStore).not.toHaveBeenCalled();
  });
});
