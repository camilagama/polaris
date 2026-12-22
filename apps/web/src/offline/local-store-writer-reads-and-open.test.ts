import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface FakeRow {
  id?: string;
  variantId?: string;
  [field: string]: unknown;
}

const fake = vi.hoisted(() => {
  const collections = new Map<string, FakeCollection>();
  const keyOf = (row: FakeRow) => String(row.id ?? row.variantId);
  const state = {
    failReady: false as boolean,
    persistedPromise: Promise.resolve() as Promise<unknown>,
  };

  class FakeCollection {
    readonly rows = new Map<string, FakeRow>();

    delete(keys: string[]) {
      for (const key of keys) {
        this.rows.delete(key);
      }
      return { isPersisted: { promise: state.persistedPromise } };
    }

    get(key: string) {
      return this.rows.get(key);
    }

    has(key: string) {
      return this.rows.has(key);
    }

    insert(rows: FakeRow[]) {
      for (const row of rows) {
        this.rows.set(keyOf(row), row);
      }
      return { isPersisted: { promise: state.persistedPromise } };
    }

    keys() {
      return this.rows.keys();
    }

    toArrayWhenReady() {
      if (state.failReady) {
        return Promise.reject(new Error("schema_mismatch"));
      }
      return Promise.resolve([...this.rows.values()]);
    }

    update(keys: string[], callback: (drafts: FakeRow[]) => void) {
      const drafts = keys.map((key) => ({ ...this.rows.get(key) }));
      callback(drafts);
      for (const draft of drafts) {
        this.rows.set(keyOf(draft), draft);
      }
      return { isPersisted: { promise: state.persistedPromise } };
    }
  }

  return {
    collections,
    coordinatorDispose: vi.fn(),
    createCollection: vi.fn((options: { id: string }) => {
      const collection = new FakeCollection();
      collections.set(options.id, collection);
      return collection;
    }),
    createPersistence: vi.fn((_options: unknown) => ({})),
    databaseClose: vi.fn(),
    state,
  };
});

vi.mock("@tanstack/db", () => ({ createCollection: fake.createCollection }));

vi.mock("@tanstack/browser-db-sqlite-persistence", () => ({
  BrowserCollectionCoordinator: class {
    dispose() {
      fake.coordinatorDispose();
    }
  },
  createBrowserWASQLitePersistence: fake.createPersistence,
  openBrowserWASQLiteOPFSDatabase: vi.fn(() =>
    Promise.resolve({ close: fake.databaseClose })
  ),
  persistedCollectionOptions: vi.fn((options: unknown) => options),
}));

import type { LocalRows } from "./bootstrap";
import { openLocalStore } from "./local-store";
import { localNamespace } from "./namespace";

type ProductRow = LocalRows["products"];
type VariantRow = LocalRows["variants"];
type SaleRow = Parameters<
  Awaited<ReturnType<typeof openStore>>["writer"]["replaceRecentSales"]
>[0][number];

const product = (id: string) => ({ id, name: id }) as unknown as ProductRow;
const variant = (id: string, productId: string) =>
  ({ id, productId }) as unknown as VariantRow;
const sale = (id: string) => ({ id }) as unknown as SaleRow;

function collectionOf(name: string) {
  const collection = fake.collections.get(`polaris-local-${name}-v1`);
  if (!collection) {
    throw new Error(`no collection ${name}`);
  }
  return collection;
}

async function openStore() {
  return await openLocalStore(await localNamespace("user-1", "org-1"));
}

describe("the local writer's reads and bookkeeping", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("navigator", { storage: { getDirectory: vi.fn() } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fake.collections.clear();
    fake.coordinatorDispose.mockClear();
    fake.databaseClose.mockClear();
    fake.createPersistence.mockClear();
    fake.state.failReady = false;
    fake.state.persistedPromise = Promise.resolve();
  });

  it("reads no sync meta before one was written, then the meta without its row id", async () => {
    const store = await openStore();
    expect(await store.writer.readMeta()).toBeNull();

    const meta = { lastSyncedAt: "2026-10-14T12:00:00.000Z" };
    await store.writer.writeMeta(meta as never);

    expect(await store.writer.readMeta()).toEqual(meta);
  });

  it("keeps the sync meta under the key older copies of this device already use", async () => {
    const store = await openStore();

    await store.writer.writeMeta({ lastSyncedAt: "x" } as never);

    expect(collectionOf("sync-meta").has("sync")).toBe(true);
  });

  it("keeps the recent sales it was given and drops the ones it was not", async () => {
    const store = await openStore();
    await store.writer.replaceRecentSales([sale("s-1"), sale("s-2")]);

    await store.writer.replaceRecentSales([sale("s-2"), sale("s-3")]);

    expect([...collectionOf("recent-sales").keys()].sort()).toEqual([
      "s-2",
      "s-3",
    ]);
  });

  it("lists the variants of the given products only", async () => {
    const store = await openStore();
    await store.writer.upsert("variants", [
      variant("v-1", "p-1"),
      variant("v-2", "p-2"),
      variant("v-3", "p-1"),
    ]);

    expect((await store.writer.variantKeysOfProducts(["p-1"])).sort()).toEqual([
      "v-1",
      "v-3",
    ]);
    expect(await store.writer.variantKeysOfProducts(["p-9"])).toEqual([]);
  });

  it("does not report a write as done before it is on disk", async () => {
    let reachDisk: () => void = () => undefined;
    fake.state.persistedPromise = new Promise<void>((resolve) => {
      reachDisk = resolve;
    });
    const store = await openStore();
    let done = false;

    const write = store.writer.upsert("products", [product("p-1")]).then(() => {
      done = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(done).toBe(false);

    reachDisk();
    await write;
    expect(done).toBe(true);
  });

  it("opens the database so that a schema mismatch fails instead of discarding data", async () => {
    await openStore();

    expect(fake.createPersistence).toHaveBeenCalledWith(
      expect.objectContaining({ schemaMismatchPolicy: "sync-absent-error" })
    );
  });

  it("releases the coordinator and the database when a collection does not become ready", async () => {
    fake.state.failReady = true;

    await expect(openStore()).rejects.toThrow("schema_mismatch");

    expect(fake.coordinatorDispose).toHaveBeenCalledTimes(1);
    expect(fake.databaseClose).toHaveBeenCalledTimes(1);
  });
});
