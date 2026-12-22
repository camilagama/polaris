import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxCommand } from "./command";
import {
  clearOutboxDatabase,
  countOutboxCommands,
  IndexedDbOutboxStorage,
  outboxDatabaseName,
} from "./indexeddb-storage";

type Key = string | number;
type Handler = ((event?: { preventDefault: () => void }) => void) | null;
type Row = Record<string, unknown>;

interface FakeRequest<T> {
  error: unknown;
  onerror: Handler;
  onsuccess: Handler;
  result: T | undefined;
}

interface IndexState {
  keyPath: string;
  name: string;
  unique: boolean;
}

interface StoreState {
  data: Map<Key, unknown>;
  indexes: IndexState[];
  keyPath: string | undefined;
}

interface DbState {
  stores: Map<string, StoreState>;
  version: number;
}

function compareKeys(left: Key, right: Key): number {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

class FakeTransaction {
  error: unknown = null;
  onabort: Handler = null;
  oncomplete: Handler = null;
  onerror: Handler = null;
  readonly mode: IDBTransactionMode;
  readonly whenFinished: Promise<void>;
  private finished: boolean;
  private markFinished: () => void = () => undefined;
  private pending: number;
  private readonly db: DbState;
  private readonly factory: FakeIndexedDb;
  private readonly names: string[];
  private readonly staged = new Map<string, Map<Key, unknown>>();

  constructor(
    db: DbState,
    names: string[],
    mode: IDBTransactionMode,
    factory: FakeIndexedDb
  ) {
    this.db = db;
    this.names = names;
    this.mode = mode;
    this.factory = factory;
    this.finished = false;
    this.pending = 0;
    this.whenFinished = new Promise<void>((resolve) => {
      this.markFinished = resolve;
    });
    for (const name of names) {
      this.staged.set(name, new Map(this.storeState(name).data));
    }
    setTimeout(() => this.settle(), 0);
  }

  private storeState(name: string): StoreState {
    const store = this.db.stores.get(name);
    if (!store) {
      throw new DOMException(name, "NotFoundError");
    }
    return store;
  }

  objectStore(name: string) {
    if (!this.names.includes(name)) {
      throw new DOMException(name, "NotFoundError");
    }
    const store = this.storeState(name);
    const rows = this.staged.get(name) as Map<Key, unknown>;
    const write = (work: () => unknown) => {
      if (this.mode === "readonly") {
        throw new DOMException(name, "ReadOnlyError");
      }
      return this.request(work);
    };
    const keyFor = (value: unknown, key: Key | undefined): Key => {
      if (store.keyPath === undefined) {
        return key as Key;
      }
      return (value as Row)[store.keyPath] as Key;
    };
    const assertUnique = (key: Key, value: unknown) => {
      for (const index of store.indexes) {
        if (!index.unique) {
          continue;
        }
        for (const [otherKey, other] of rows) {
          if (
            otherKey !== key &&
            (other as Row)[index.keyPath] === (value as Row)[index.keyPath]
          ) {
            throw new DOMException(index.name, "ConstraintError");
          }
        }
      }
    };
    return {
      add: (value: unknown, key?: Key) =>
        write(() => {
          const resolved = keyFor(value, key);
          if (rows.has(resolved)) {
            throw new DOMException(String(resolved), "ConstraintError");
          }
          assertUnique(resolved, value);
          rows.set(resolved, value);
          return resolved;
        }),
      clear: () =>
        write(() => {
          rows.clear();
        }),
      count: () => this.request(() => rows.size),
      delete: (key: Key) =>
        write(() => {
          rows.delete(key);
        }),
      get: (key: Key) => this.request(() => rows.get(key)),
      getAll: () =>
        this.request(() =>
          [...rows.entries()]
            .sort(([left], [right]) => compareKeys(left, right))
            .map(([, value]) => value)
        ),
      put: (value: unknown, key?: Key) =>
        write(() => {
          const resolved = keyFor(value, key);
          assertUnique(resolved, value);
          rows.set(resolved, value);
          return resolved;
        }),
    };
  }

  abort(): void {
    if (this.finished) {
      throw new DOMException("finished", "InvalidStateError");
    }
    this.finish(false, new DOMException("aborted", "AbortError"));
  }

  private request<T>(work: () => T): FakeRequest<T> {
    const request: FakeRequest<T> = {
      error: null,
      onerror: null,
      onsuccess: null,
      result: undefined,
    };
    this.pending += 1;
    setTimeout(() => {
      this.pending -= 1;
      if (this.finished) {
        return;
      }
      try {
        request.result = work();
      } catch (error) {
        request.error = error;
        request.onerror?.({ preventDefault: () => undefined });
        this.onerror?.({ preventDefault: () => undefined });
        this.finish(false, error);
        return;
      }
      request.onsuccess?.();
      setTimeout(() => this.settle(), 0);
    }, 0);
    return request;
  }

  private settle(): void {
    if (this.finished || this.pending > 0) {
      return;
    }
    if (this.mode === "readwrite" && this.factory.failCommit) {
      this.finish(false, new DOMException("full", "QuotaExceededError"));
      return;
    }
    this.finish(true, null);
  }

  private finish(success: boolean, error: unknown): void {
    this.finished = true;
    this.error = error;
    this.markFinished();
    if (success) {
      if (this.mode === "readwrite") {
        for (const [name, rows] of this.staged) {
          this.storeState(name).data = rows;
        }
      }
      this.oncomplete?.();
      return;
    }
    this.onabort?.();
  }
}

class FakeConnection {
  private closed: boolean;
  private readonly db: DbState;
  private readonly factory: FakeIndexedDb;
  upgrading: boolean;

  constructor(db: DbState, factory: FakeIndexedDb, upgrading: boolean) {
    this.db = db;
    this.factory = factory;
    this.upgrading = upgrading;
    this.closed = false;
    factory.openConnections += 1;
  }

  get objectStoreNames() {
    const names = [...this.db.stores.keys()];
    return Object.assign(names, {
      contains: (name: string) => names.includes(name),
    });
  }

  createObjectStore(name: string, options?: { keyPath?: string }) {
    if (!this.upgrading) {
      throw new DOMException(name, "InvalidStateError");
    }
    const store: StoreState = {
      data: new Map(),
      indexes: [],
      keyPath: options?.keyPath,
    };
    this.db.stores.set(name, store);
    return {
      createIndex: (
        indexName: string,
        keyPath: string,
        indexOptions?: { unique?: boolean }
      ) => {
        store.indexes.push({
          keyPath,
          name: indexName,
          unique: indexOptions?.unique === true,
        });
      },
    };
  }

  transaction(scope: string | string[], mode: IDBTransactionMode = "readonly") {
    const names = typeof scope === "string" ? [scope] : scope;
    if (names.length === 0) {
      throw new DOMException("empty", "InvalidAccessError");
    }
    for (const name of names) {
      if (!this.db.stores.has(name)) {
        throw new DOMException(name, "NotFoundError");
      }
    }
    this.factory.modes.push(mode);
    const transaction = new FakeTransaction(this.db, names, mode, this.factory);
    this.factory.transactions.push(transaction);
    return transaction;
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.factory.openConnections -= 1;
    }
  }
}

interface OpenRequest extends FakeRequest<FakeConnection> {
  onblocked: Handler;
  onupgradeneeded: Handler;
  transaction: { abort: () => void } | null;
}

class FakeIndexedDb {
  blocked: boolean;
  readonly dbs = new Map<string, DbState>();
  failCommit: boolean;
  readonly modes: IDBTransactionMode[] = [];
  openConnections = 0;
  readonly transactions: FakeTransaction[] = [];
  readonly openCalls: [string, number | undefined][] = [];
  openError: { message?: string } | null = null;
  preventedErrors = 0;

  constructor() {
    this.blocked = false;
    this.failCommit = false;
  }

  seed(
    name: string,
    stores: Record<string, { keyPath?: string; rows?: [Key, unknown][] }>
  ): void {
    const db: DbState = { stores: new Map(), version: 1 };
    for (const [storeName, spec] of Object.entries(stores)) {
      db.stores.set(storeName, {
        data: new Map(spec.rows ?? []),
        indexes: [],
        keyPath: spec.keyPath,
      });
    }
    this.dbs.set(name, db);
  }

  async allSettled(): Promise<void> {
    await Promise.all(this.transactions.map((item) => item.whenFinished));
  }

  rows(name: string, store: string): [Key, unknown][] {
    return [...(this.dbs.get(name)?.stores.get(store)?.data ?? [])];
  }

  open(name: string, version?: number): OpenRequest {
    this.openCalls.push([name, version]);
    const request: OpenRequest = {
      error: null,
      onblocked: null,
      onerror: null,
      onsuccess: null,
      onupgradeneeded: null,
      result: undefined,
      transaction: null,
    };
    setTimeout(() => this.deliver(name, version, request), 0);
    return request;
  }

  private deliver(
    name: string,
    version: number | undefined,
    request: OpenRequest
  ): void {
    if (this.blocked) {
      request.onblocked?.();
      return;
    }
    if (this.openError) {
      request.error = this.openError.message
        ? { message: this.openError.message }
        : null;
      request.onerror?.({ preventDefault: () => undefined });
      return;
    }
    const existing = this.dbs.get(name);
    if (existing) {
      request.result = new FakeConnection(existing, this, false);
      request.onsuccess?.();
      return;
    }
    const db: DbState = { stores: new Map(), version: version ?? 1 };
    this.dbs.set(name, db);
    const connection = new FakeConnection(db, this, true);
    let aborted = false;
    request.result = connection;
    request.transaction = {
      abort: () => {
        aborted = true;
      },
    };
    request.onupgradeneeded?.();
    connection.upgrading = false;
    if (aborted) {
      this.dbs.delete(name);
      connection.close();
      request.result = undefined;
      request.error = new DOMException("aborted", "AbortError");
      request.onerror?.({
        preventDefault: () => {
          this.preventedErrors += 1;
        },
      });
      return;
    }
    request.onsuccess?.();
  }
}

const NAME = outboxDatabaseName("ns");
const COMMANDS = "commands";
const META = "meta";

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

let idb: FakeIndexedDb;

beforeEach(() => {
  idb = new FakeIndexedDb();
  vi.stubGlobal("indexedDB", idb);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("outboxDatabaseName", () => {
  it("is the prefix followed by the namespace key", () => {
    expect(outboxDatabaseName("abc")).toBe("polaris-outbox-abc");
    expect(outboxDatabaseName("")).toBe("polaris-outbox-");
  });
});

describe("IndexedDbOutboxStorage.open", () => {
  it("creates the database at version 1 with commands keyed by commandId, a unique seq index and a meta store", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);

    expect(idb.openCalls).toEqual([[NAME, 1]]);
    const db = idb.dbs.get(NAME) as DbState;
    expect([...db.stores.keys()].sort()).toEqual([COMMANDS, META]);
    expect(db.stores.get(COMMANDS)).toMatchObject({
      indexes: [{ keyPath: "seq", name: "seq", unique: true }],
      keyPath: "commandId",
    });
    expect(db.stores.get(META)?.keyPath).toBeUndefined();
    storage.close();
  });

  it("refuses with a readable error when the browser has no IndexedDB", async () => {
    vi.stubGlobal("indexedDB", undefined);

    await expect(IndexedDbOutboxStorage.open(NAME)).rejects.toMatchObject({
      message: "Este navegador não disponibiliza IndexedDB para o outbox.",
      name: "OutboxStorageUnavailableError",
    });
  });

  it("refuses with the browser's message when opening fails", async () => {
    idb.openError = { message: "disk on fire" };

    await expect(IndexedDbOutboxStorage.open(NAME)).rejects.toMatchObject({
      message: "disk on fire",
      name: "OutboxStorageUnavailableError",
    });
  });

  it("refuses with a generic message when opening fails without a reason", async () => {
    idb.openError = {};

    await expect(IndexedDbOutboxStorage.open(NAME)).rejects.toMatchObject({
      message: "Falha ao abrir o outbox.",
    });
  });

  it("refuses when another connection blocks the open", async () => {
    idb.blocked = true;

    await expect(IndexedDbOutboxStorage.open(NAME)).rejects.toMatchObject({
      message: "O outbox está bloqueado.",
      name: "OutboxStorageUnavailableError",
    });
  });

  it("closes its connection on close()", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);
    expect(idb.openConnections).toBe(1);

    storage.close();

    expect(idb.openConnections).toBe(0);
  });
});

describe("IndexedDbOutboxStorage.transaction", () => {
  it("stores, reads, lists and deletes commands by commandId", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);
    const first = command(1);
    const second = command(2);

    await storage.transaction(async (tx) => {
      await tx.put(second);
      await tx.put(first);
    });

    await expect(
      storage.transaction((tx) => tx.get(first.commandId))
    ).resolves.toEqual(first);
    await expect(storage.transaction((tx) => tx.all())).resolves.toEqual([
      first,
      second,
    ]);

    await storage.transaction((tx) => tx.delete(first.commandId));

    await expect(storage.transaction((tx) => tx.all())).resolves.toEqual([
      second,
    ]);
    storage.close();
  });

  it("updates a stored command when it is put again", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);
    const queued = command(1);
    await storage.transaction((tx) => tx.put(queued));

    await storage.transaction((tx) =>
      tx.put({ ...queued, attempts: 1, status: "sending" })
    );

    await expect(
      storage.transaction((tx) => tx.get(queued.commandId))
    ).resolves.toMatchObject({ attempts: 1, status: "sending" });
    storage.close();
  });

  it("numbers commands 1, 2, 3 across transactions and across reopening", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);

    const first = await storage.transaction((tx) => tx.nextSeq());
    const second = await storage.transaction((tx) => tx.nextSeq());
    storage.close();
    const reopened = await IndexedDbOutboxStorage.open(NAME);
    const third = await reopened.transaction((tx) => tx.nextSeq());

    expect([first, second, third]).toEqual([1, 2, 3]);
    expect(idb.rows(NAME, META)).toEqual([["lastSeq", 3]]);
    reopened.close();
  });

  it("opens one readwrite transaction over commands and meta", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);

    await storage.transaction((tx) => tx.nextSeq());

    expect(idb.modes).toEqual(["readwrite"]);
    storage.close();
  });

  it("has committed everything by the time the transaction resolves", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);

    await storage.transaction(async (tx) => {
      await tx.put(command(1, { seq: await tx.nextSeq() }));
    });

    expect(idb.rows(NAME, COMMANDS)).toHaveLength(1);
    expect(idb.rows(NAME, META)).toEqual([["lastSeq", 1]]);
    storage.close();
  });

  it("rolls back every write and rethrows when the work fails", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);
    const failure = new Error("boom");

    await expect(
      storage.transaction(async (tx) => {
        await tx.put(command(1));
        await tx.nextSeq();
        throw failure;
      })
    ).rejects.toBe(failure);
    await idb.allSettled();

    expect(idb.rows(NAME, COMMANDS)).toEqual([]);
    expect(idb.rows(NAME, META)).toEqual([]);
    storage.close();
  });

  it("rejects when the browser aborts the transaction at commit", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);
    idb.failCommit = true;

    await expect(
      storage.transaction((tx) => tx.put(command(1)))
    ).rejects.toMatchObject({ name: "QuotaExceededError" });

    expect(idb.rows(NAME, COMMANDS)).toEqual([]);
    storage.close();
  });

  it("refuses two commands with the same seq", async () => {
    const storage = await IndexedDbOutboxStorage.open(NAME);
    await storage.transaction((tx) => tx.put(command(1)));

    await expect(
      storage.transaction((tx) => tx.put(command(2, { seq: 1 })))
    ).rejects.toMatchObject({ name: "ConstraintError" });

    expect(idb.rows(NAME, COMMANDS)).toHaveLength(1);
    storage.close();
  });
});

describe("countOutboxCommands", () => {
  it("is 0 for a database that does not exist, and never creates it", async () => {
    await expect(countOutboxCommands(NAME)).resolves.toBe(0);

    expect(idb.dbs.has(NAME)).toBe(false);
    expect(idb.openCalls).toEqual([[NAME, undefined]]);
    expect(idb.openConnections).toBe(0);
  });

  it("counts the commands of an existing database, reading only, and closes the connection", async () => {
    idb.seed(NAME, {
      [COMMANDS]: {
        keyPath: "commandId",
        rows: [
          ["a", command(1)],
          ["b", command(2)],
        ],
      },
      [META]: {},
    });

    await expect(countOutboxCommands(NAME)).resolves.toBe(2);

    expect(idb.modes).toEqual(["readonly"]);
    expect(idb.openConnections).toBe(0);
  });

  it("is 0 for a database laid out without a commands store", async () => {
    idb.seed(NAME, { other: { rows: [["k", 1]] } });

    await expect(countOutboxCommands(NAME)).resolves.toBe(0);
    expect(idb.openConnections).toBe(0);
  });

  it("marks the failed open of a missing database as handled", async () => {
    await countOutboxCommands(NAME);

    expect(idb.preventedErrors).toBe(1);
  });
});

describe("clearOutboxDatabase", () => {
  const seeded = () =>
    idb.seed(NAME, {
      [COMMANDS]: {
        keyPath: "commandId",
        rows: [
          ["a", command(1)],
          ["b", command(2)],
          ["c", command(3)],
        ],
      },
      [META]: { rows: [["lastSeq", 3]] },
    });

  it("lets allow see 0 and creates nothing when the database does not exist", async () => {
    const allow = vi.fn();

    await expect(clearOutboxDatabase(NAME, allow)).resolves.toBe(0);

    expect(allow.mock.calls).toEqual([[0]]);
    expect(idb.dbs.has(NAME)).toBe(false);
  });

  it("lets allow see 0 and resolves 0 for a database with no stores", async () => {
    idb.seed(NAME, {});
    const allow = vi.fn();

    await expect(clearOutboxDatabase(NAME, allow)).resolves.toBe(0);

    expect(allow.mock.calls).toEqual([[0]]);
    expect(idb.openConnections).toBe(0);
  });

  it("shows allow the count, empties every store in one readwrite transaction and keeps the database", async () => {
    seeded();
    const allow = vi.fn();

    await expect(clearOutboxDatabase(NAME, allow)).resolves.toBe(3);

    expect(allow.mock.calls).toEqual([[3]]);
    expect(idb.modes).toEqual(["readwrite"]);
    expect(idb.rows(NAME, COMMANDS)).toEqual([]);
    expect(idb.rows(NAME, META)).toEqual([]);
    expect(idb.dbs.has(NAME)).toBe(true);
    expect(idb.openConnections).toBe(0);
  });

  it("clears nothing and rejects with the refusal when allow throws", async () => {
    seeded();
    const refusal = new Error("pending");

    const allow = vi.fn(() => {
      throw refusal;
    });

    await expect(clearOutboxDatabase(NAME, allow)).rejects.toBe(refusal);

    expect(allow.mock.calls).toEqual([[3]]);

    expect(idb.rows(NAME, COMMANDS)).toHaveLength(3);
    expect(idb.rows(NAME, META)).toEqual([["lastSeq", 3]]);
    expect(idb.openConnections).toBe(0);
  });

  it("empties a foreign layout without a commands store", async () => {
    idb.seed(NAME, { other: { rows: [["k", 1]] } });
    const allow = vi.fn();

    await expect(clearOutboxDatabase(NAME, allow)).resolves.toBe(0);

    expect(allow.mock.calls).toEqual([[0]]);
    expect(idb.rows(NAME, "other")).toEqual([]);
    expect(idb.openConnections).toBe(0);
  });
});
