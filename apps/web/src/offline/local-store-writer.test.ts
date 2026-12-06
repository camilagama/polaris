import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface FakeRow {
  id?: string;
  variantId?: string;
  [field: string]: unknown;
}

const fake = vi.hoisted(() => {
  const collections = new Map<string, FakeCollection>();
  const persisted = { isPersisted: { promise: Promise.resolve() } };
  const keyOf = (row: FakeRow) => String(row.id ?? row.variantId);

  class FakeCollection {
    readonly rows = new Map<string, FakeRow>();
    readonly calls = {
      delete: [] as string[][],
      insert: [] as FakeRow[][],
      update: [] as string[][],
    };

    delete(keys: string[]) {
      this.calls.delete.push(keys);
      for (const key of keys) {
        this.rows.delete(key);
      }
      return persisted;
    }

    get(key: string) {
      return this.rows.get(key);
    }

    has(key: string) {
      return this.rows.has(key);
    }

    insert(rows: FakeRow[]) {
      this.calls.insert.push(rows);
      for (const row of rows) {
        this.rows.set(keyOf(row), row);
      }
      return persisted;
    }

    keys() {
      return this.rows.keys();
    }

    toArrayWhenReady() {
      return Promise.resolve([...this.rows.values()]);
    }

    update(keys: string[], callback: (drafts: FakeRow[]) => void) {
      this.calls.update.push(keys);
      const drafts = keys.map((key) => ({ ...this.rows.get(key) }));
      callback(drafts);
      for (const draft of drafts) {
        this.rows.set(keyOf(draft), draft);
      }
      return persisted;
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
    databaseClose: vi.fn(),
  };
});

vi.mock("@tanstack/db", () => ({ createCollection: fake.createCollection }));

vi.mock("@tanstack/browser-db-sqlite-persistence", () => ({
  BrowserCollectionCoordinator: class {
    dispose() {
      fake.coordinatorDispose();
    }
  },
  createBrowserWASQLitePersistence: vi.fn(() => ({})),
  openBrowserWASQLiteOPFSDatabase: vi.fn(() =>
    Promise.resolve({ close: fake.databaseClose })
  ),
  persistedCollectionOptions: vi.fn((options: unknown) => options),
}));

import type { LocalRows } from "./bootstrap";
import { openLocalStore, wipeLocalStore } from "./local-store";
import { localNamespace } from "./namespace";

type ProductRow = LocalRows["products"];

const product = (id: string, name: string) =>
  ({ id, name }) as unknown as ProductRow;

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

describe("what the local writer persists", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("navigator", { storage: { getDirectory: vi.fn() } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fake.collections.clear();
    fake.coordinatorDispose.mockClear();
    fake.databaseClose.mockClear();
  });

  it("inserts the new rows and updates the ones it already has, each in one call", async () => {
    const store = await openStore();
    await store.writer.upsert("products", [product("p-1", "Camiseta")]);
    const products = collectionOf("products");

    await store.writer.upsert("products", [
      product("p-1", "Camiseta lisa"),
      product("p-2", "Boné"),
    ]);

    expect(products.calls.insert).toEqual([
      [product("p-1", "Camiseta")],
      [product("p-2", "Boné")],
    ]);
    expect(products.calls.update).toEqual([["p-1"]]);
    expect(products.get("p-1")).toEqual(product("p-1", "Camiseta lisa"));
  });

  it("merges an update field by field: what it does not send stays, what it sends changes", async () => {
    const store = await openStore();
    const products = collectionOf("products");
    await store.writer.upsert("products", [
      { id: "p-1", name: "Camiseta", sku: "CAM-1" } as unknown as ProductRow,
    ]);

    await store.writer.upsert("products", [
      { id: "p-1", name: "Camiseta lisa" } as unknown as ProductRow,
    ]);

    expect(products.get("p-1")).toEqual({
      id: "p-1",
      name: "Camiseta lisa",
      sku: "CAM-1",
    });
  });

  it("does not call the update when every row is new, nor the insert when none is", async () => {
    const store = await openStore();
    const products = collectionOf("products");

    await store.writer.upsert("products", [product("p-1", "Camiseta")]);
    expect(products.calls.update).toEqual([]);

    await store.writer.upsert("products", [product("p-1", "Camiseta lisa")]);
    expect(products.calls.insert).toHaveLength(1);
  });

  it("writes nothing for an empty list", async () => {
    const store = await openStore();
    const products = collectionOf("products");

    await store.writer.upsert("products", []);

    expect(products.calls).toEqual({ delete: [], insert: [], update: [] });
  });

  it("removes only the keys it has, and calls nothing when none is there", async () => {
    const store = await openStore();
    const products = collectionOf("products");
    await store.writer.upsert("products", [
      product("p-1", "Camiseta"),
      product("p-2", "Boné"),
    ]);

    await store.writer.remove("products", ["p-1", "p-9"]);
    await store.writer.remove("products", ["p-9"]);

    expect(products.calls.delete).toEqual([["p-1"]]);
    expect([...products.keys()]).toEqual(["p-2"]);
  });
});

describe("the local store's life", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("navigator", { storage: { getDirectory: vi.fn() } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fake.collections.clear();
    fake.coordinatorDispose.mockClear();
    fake.databaseClose.mockClear();
  });

  it("releases the coordinator and the database once, however many times it is closed", async () => {
    const store = await openStore();

    await store.close();
    await store.close();

    expect(fake.coordinatorDispose).toHaveBeenCalledTimes(1);
    expect(fake.databaseClose).toHaveBeenCalledTimes(1);
  });

  it("says the context is not secure when there is no window at all", async () => {
    vi.stubGlobal("window", undefined);

    await expect(openStore()).rejects.toMatchObject({
      message: expect.stringContaining("contexto seguro"),
      name: "LocalStoreUnavailableError",
    });
  });

  it("says the browser has no OPFS when there is no navigator at all", async () => {
    vi.stubGlobal("navigator", undefined);

    await expect(openStore()).rejects.toMatchObject({
      message: expect.stringContaining("OPFS"),
      name: "LocalStoreUnavailableError",
    });
  });

  it("does not hide a failure to delete a file that is not 'not found'", async () => {
    const denied = new DOMException("denied", "NotAllowedError");
    vi.stubGlobal("navigator", {
      storage: {
        getDirectory: async () => ({
          removeEntry: () => Promise.reject(denied),
        }),
      },
    });

    await expect(
      wipeLocalStore(await localNamespace("user-1", "org-1"))
    ).rejects.toBe(denied);
  });
});
