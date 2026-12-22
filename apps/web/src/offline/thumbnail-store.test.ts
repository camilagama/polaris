import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openThumbnailDisk, wipeThumbnails } from "./thumbnail-store";

type Handler = (() => void) | null;

interface FakeRequest<T> {
  error: Error | null;
  onerror: Handler;
  onsuccess: Handler;
  result: T;
}

interface Controls {
  blockDelete: boolean;
  blockOpen: boolean;
  cursorFailure: { error: Error } | null;
  deleteFailure: { error: Error | null } | null;
  openFailure: { message: string | null } | null;
  throwOnOpen: Error | null;
  transactionFault: { error: Error | null; kind: "abort" | "error" } | null;
}

interface FakeDatabase {
  connections: Set<FakeConnection>;
  indexes: Map<string, string[]>;
  records: Map<string, Record<string, unknown>>;
}

type Mode = "readonly" | "readwrite";

function request<T>(result: T): FakeRequest<T> {
  return { error: null, onerror: null, onsuccess: null, result };
}

function compareKeys(a: unknown[], b: unknown[]): number {
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index] as number;
    const right = b[index] as number;
    if (left !== right) {
      return left < right ? -1 : 1;
    }
  }
  return 0;
}

class FakeConnection {
  closed: boolean;
  closeCalls = 0;
  onclose: Handler = null;
  onversionchange: Handler = null;
  readonly db: FakeDatabase;
  readonly controls: Controls;

  constructor(db: FakeDatabase, controls: Controls) {
    this.closed = false;
    this.db = db;
    this.controls = controls;
  }

  createObjectStore(_name: string, options: { keyPath: string }) {
    const { indexes } = this.db;
    expect(options.keyPath).toBe("assetId");
    return {
      createIndex: (name: string, keyPath: string[]) => {
        indexes.set(name, keyPath);
      },
    };
  }

  close() {
    this.closeCalls += 1;
    this.closed = true;
    this.db.connections.delete(this);
  }

  transaction(storeName: string, mode: Mode) {
    if (this.closed) {
      throw new Error("InvalidStateError");
    }
    expect(storeName).toBe("thumbnails");
    const fault = this.controls.transactionFault;
    this.controls.transactionFault = null;
    return new FakeTransaction(this.db, this.controls, mode, fault);
  }
}

class FakeTransaction {
  error: Error | null = null;
  oncomplete: Handler = null;
  onerror: Handler = null;
  onabort: Handler = null;
  private pending = 0;
  private generation = 0;
  private readonly db: FakeDatabase;
  private readonly controls: Controls;
  private readonly mode: Mode;
  private readonly fault: Controls["transactionFault"];

  constructor(
    db: FakeDatabase,
    controls: Controls,
    mode: Mode,
    fault: Controls["transactionFault"]
  ) {
    this.db = db;
    this.controls = controls;
    this.mode = mode;
    this.fault = fault;
  }

  private settle() {
    this.pending -= 1;
    const { generation } = this;
    setTimeout(() => {
      if (this.pending > 0 || generation !== this.generation) {
        return;
      }
      if (this.fault) {
        this.error = this.fault.error;
        (this.fault.kind === "abort" ? this.onabort : this.onerror)?.();
        return;
      }
      this.oncomplete?.();
    }, 0);
  }

  private issue<T>(result: T): FakeRequest<T> {
    this.generation += 1;
    this.pending += 1;
    const source = request(result);
    queueMicrotask(() => {
      source.onsuccess?.();
      this.settle();
    });
    return source;
  }

  private requireWrite() {
    if (this.mode !== "readwrite") {
      throw new Error("ReadOnlyError");
    }
  }

  objectStore(_name: string) {
    const { records, indexes } = this.db;
    return {
      count: (id: string) => this.issue(records.has(id) ? 1 : 0),
      delete: (id: string) => {
        this.requireWrite();
        records.delete(id);
        return this.issue(undefined);
      },
      get: (id: string) => this.issue(records.get(id)),
      index: (name: string) => {
        const keyPath = indexes.get(name);
        if (!keyPath) {
          throw new Error("NotFoundError");
        }
        return {
          openKeyCursor: () => this.openCursor(records, keyPath),
        };
      },
      put: (record: Record<string, unknown>) => {
        this.requireWrite();
        if (typeof record.assetId !== "string") {
          throw new Error("DataError");
        }
        records.set(record.assetId, { ...record });
        return this.issue(record.assetId);
      },
    };
  }

  private openCursor(
    records: Map<string, Record<string, unknown>>,
    keyPath: string[]
  ) {
    const entries = [...records.values()]
      .map((record) => ({
        key: keyPath.map((field) => record[field]),
        primaryKey: record.assetId as string,
      }))
      .sort(
        (a, b) =>
          compareKeys(a.key, b.key) ||
          (a.primaryKey < b.primaryKey
            ? -1
            : Number(a.primaryKey > b.primaryKey))
      );
    let position = 0;
    const source = request<unknown>(null);
    const advance = () => {
      this.generation += 1;
      this.pending += 1;
      const entry = entries[position];
      position += 1;
      source.result = entry
        ? { continue: advance, key: entry.key, primaryKey: entry.primaryKey }
        : null;
      const failure = this.controls.cursorFailure;
      queueMicrotask(() => {
        if (failure) {
          source.error = failure.error;
          source.onerror?.();
        } else {
          source.onsuccess?.();
        }
        this.settle();
      });
    };
    advance();
    return source;
  }
}

class FakeIndexedDb {
  readonly databases = new Map<string, FakeDatabase>();
  readonly openCalls: [string, number][] = [];
  readonly controls: Controls = {
    blockDelete: false,
    blockOpen: false,
    cursorFailure: null,
    deleteFailure: null,
    openFailure: null,
    throwOnOpen: null,
    transactionFault: null,
  };

  connectionsOf(name: string): FakeConnection[] {
    return [...(this.databases.get(name)?.connections ?? [])];
  }

  open(name: string, version: number) {
    this.openCalls.push([name, version]);
    if (this.controls.throwOnOpen) {
      throw this.controls.throwOnOpen;
    }
    const opening = Object.assign(request<FakeConnection | null>(null), {
      onblocked: null as Handler,
      onupgradeneeded: null as Handler,
    });
    queueMicrotask(() => {
      const { blockOpen, openFailure } = this.controls;
      if (openFailure) {
        opening.error = openFailure.message
          ? new Error(openFailure.message)
          : null;
        opening.onerror?.();
        return;
      }
      if (blockOpen) {
        opening.onblocked?.();
        return;
      }
      let db = this.databases.get(name);
      const created = !db;
      if (!db) {
        db = { connections: new Set(), indexes: new Map(), records: new Map() };
        this.databases.set(name, db);
      }
      const connection = new FakeConnection(db, this.controls);
      db.connections.add(connection);
      opening.result = connection;
      if (created) {
        opening.onupgradeneeded?.();
      }
      opening.onsuccess?.();
    });
    return opening;
  }

  deleteDatabase(name: string) {
    const deleting = Object.assign(request<undefined>(undefined), {
      onblocked: null as Handler,
    });
    queueMicrotask(() => {
      const { blockDelete, deleteFailure } = this.controls;
      if (deleteFailure) {
        deleting.error = deleteFailure.error;
        deleting.onerror?.();
        return;
      }
      for (const connection of this.connectionsOf(name)) {
        connection.onversionchange?.();
      }
      if (blockDelete) {
        deleting.onblocked?.();
        return;
      }
      this.databases.delete(name);
      deleting.onsuccess?.();
    });
    return deleting;
  }
}

const NAMESPACE = "ns1";
const DATABASE = "polaris-thumbnails-ns1";

function bytes(length: number): ArrayBuffer {
  return new Uint8Array(length).fill(7).buffer;
}

let fake: FakeIndexedDb;

beforeEach(() => {
  fake = new FakeIndexedDb();
  vi.stubGlobal("indexedDB", fake);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("opening the thumbnails database of a namespace", () => {
  it("opens the database named after the namespace key, at version 1", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);

    expect(fake.openCalls).toEqual([[DATABASE, 1]]);
    disk.close();
  });

  it("refuses in a browser without IndexedDB, so the cache stays in memory", async () => {
    vi.stubGlobal("indexedDB", undefined);

    await expect(openThumbnailDisk(NAMESPACE)).rejects.toMatchObject({
      message: "indexeddb_unavailable",
      name: "ThumbnailStorageUnavailableError",
    });
  });

  it("hands back the error of a browser that throws on open", async () => {
    const failure = new Error("SecurityError");
    fake.controls.throwOnOpen = failure;

    await expect(openThumbnailDisk(NAMESPACE)).rejects.toBe(failure);
  });

  it("reports the message of the open error, or a stable one when there is none", async () => {
    fake.controls.openFailure = { message: "disk full" };
    await expect(openThumbnailDisk(NAMESPACE)).rejects.toMatchObject({
      message: "disk full",
      name: "ThumbnailStorageUnavailableError",
    });

    fake.controls.openFailure = { message: null };
    await expect(openThumbnailDisk(NAMESPACE)).rejects.toMatchObject({
      message: "indexeddb_open_failed",
    });
  });

  it("reports a blocked open as unavailable", async () => {
    fake.controls.blockOpen = true;

    await expect(openThumbnailDisk(NAMESPACE)).rejects.toMatchObject({
      message: "indexeddb_blocked",
      name: "ThumbnailStorageUnavailableError",
    });
  });
});

describe("what the disk keeps", () => {
  it("says which of the asked ids are there, without the others", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);
    await disk.write("a", bytes(3), 1, 1000);
    await disk.write("c", bytes(3), 2, 1000);

    expect(await disk.has(["a", "b", "c"])).toEqual(new Set(["a", "c"]));
    expect(await disk.has([])).toEqual(new Set());
    disk.close();
  });

  it("gives back the bytes written, and undefined for an id that is not there", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);
    await disk.write("a", bytes(3), 1, 1000);

    const taken = await disk.take("a", 2);

    expect(taken?.byteLength).toBe(3);
    expect(new Uint8Array(taken as ArrayBuffer)).toEqual(
      new Uint8Array([7, 7, 7])
    );
    expect(await disk.take("missing", 3)).toBeUndefined();
    expect(await disk.has(["missing"])).toEqual(new Set());
    disk.close();
  });

  it("makes the least recently used leave first when the budget is exceeded", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);
    await disk.write("a", bytes(6), 1, 10);
    await disk.write("b", bytes(6), 2, 10);

    expect(await disk.has(["a", "b"])).toEqual(new Set(["b"]));
    disk.close();
  });

  it("counts the real size of each image against the budget", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);
    await disk.write("a", bytes(6), 1, 10);
    await disk.write("b", bytes(4), 2, 10);

    expect(await disk.has(["a", "b"])).toEqual(new Set(["a", "b"]));
    disk.close();
  });

  it("never evicts the image just written, even when it alone is above the budget", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);
    await disk.write("a", bytes(3), 1, 10);
    await disk.write("big", bytes(20), 2, 10);

    expect(await disk.has(["a", "big"])).toEqual(new Set(["big"]));
    disk.close();
  });

  it("counts a read as a use: the image taken stays and the idle one leaves", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);
    await disk.write("a", bytes(4), 1, 10);
    await disk.write("b", bytes(4), 2, 10);

    await disk.take("a", 10);
    await disk.write("c", bytes(4), 11, 10);

    expect(await disk.has(["a", "b", "c"])).toEqual(new Set(["a", "c"]));
    disk.close();
  });

  it("counts a touch as a use, and a touch of an id that is not there writes nothing", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);
    await disk.write("a", bytes(4), 1, 10);
    await disk.write("b", bytes(4), 2, 10);

    await disk.touch("a", 10);
    await disk.touch("ghost", 10);
    await disk.write("c", bytes(4), 11, 10);

    expect(await disk.has(["a", "b", "c", "ghost"])).toEqual(
      new Set(["a", "c"])
    );
    disk.close();
  });

  it("takes the last use and the size from the index entry, in that order", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);
    await disk.write("old-small", bytes(2), 1, 100);
    await disk.write("new-big", bytes(9), 5, 100);
    await disk.write("probe", bytes(2), 6, 12);

    expect(await disk.has(["old-small", "new-big", "probe"])).toEqual(
      new Set(["new-big", "probe"])
    );
    disk.close();
  });

  it("fails the write with the error of an aborted or failed transaction", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);

    fake.controls.transactionFault = { error: null, kind: "abort" };
    await expect(disk.write("a", bytes(1), 1, 10)).rejects.toThrow(
      "indexeddb_aborted"
    );

    const failure = new Error("quota");
    fake.controls.transactionFault = { error: failure, kind: "abort" };
    await expect(disk.write("a", bytes(1), 1, 10)).rejects.toBe(failure);

    fake.controls.transactionFault = { error: null, kind: "error" };
    await expect(disk.write("a", bytes(1), 1, 10)).rejects.toThrow(
      "indexeddb_failed"
    );

    const refused = new Error("constraint");
    fake.controls.transactionFault = { error: refused, kind: "error" };
    await expect(disk.write("a", bytes(1), 1, 10)).rejects.toBe(refused);
    disk.close();
  });

  it("fails the write when the usage cursor fails", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);

    fake.controls.cursorFailure = { error: new Error("cursor broke") };
    await expect(disk.write("a", bytes(1), 1, 10)).rejects.toThrow(
      "cursor broke"
    );
    disk.close();
  });
});

describe("a disk that was closed", () => {
  it("refuses every operation and closes the connection only once", async () => {
    const disk = await openThumbnailDisk(NAMESPACE);
    const [connection] = fake.connectionsOf(DATABASE);

    disk.close();
    disk.close();

    expect(connection?.closeCalls).toBe(1);
    const refused = { message: "thumbnails_closed" };
    await expect(disk.has(["a"])).rejects.toMatchObject(refused);
    await expect(disk.take("a", 1)).rejects.toMatchObject(refused);
    await expect(disk.touch("a", 1)).rejects.toMatchObject(refused);
    await expect(disk.write("a", bytes(1), 1, 10)).rejects.toMatchObject({
      ...refused,
      name: "ThumbnailStorageUnavailableError",
    });
  });

  it("does not tell its own owner that the database is gone", async () => {
    const onGone = vi.fn();
    const disk = await openThumbnailDisk(NAMESPACE, onGone);

    disk.close();
    await wipeThumbnails(NAMESPACE);

    expect(onGone).not.toHaveBeenCalled();
  });
});

describe("a database that goes away under an open cache", () => {
  it("tells the owner once when another tab upgrades or deletes it, and closes the connection", async () => {
    const onGone = vi.fn();
    const disk = await openThumbnailDisk(NAMESPACE, onGone);
    const [connection] = fake.connectionsOf(DATABASE);

    connection?.onversionchange?.();
    connection?.onversionchange?.();

    expect(onGone).toHaveBeenCalledTimes(1);
    expect(connection?.closed).toBe(true);
    await expect(disk.has(["a"])).rejects.toMatchObject({
      message: "thumbnails_closed",
    });
  });

  it("tells the owner once when the browser closes the connection", async () => {
    const onGone = vi.fn();
    await openThumbnailDisk(NAMESPACE, onGone);
    const [connection] = fake.connectionsOf(DATABASE);

    connection?.onclose?.();
    connection?.onclose?.();

    expect(onGone).toHaveBeenCalledTimes(1);
  });
});

describe("wiping the thumbnails of a namespace", () => {
  it("deletes the database and lets the open caches of this tab go before it", async () => {
    const onGone = vi.fn();
    const other = vi.fn();
    const disk = await openThumbnailDisk(NAMESPACE, onGone);
    await disk.write("a", bytes(3), 1, 1000);
    const another = await openThumbnailDisk("ns2", other);

    const wiping = wipeThumbnails(NAMESPACE);

    expect(onGone).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    await wiping;
    expect(fake.databases.has(DATABASE)).toBe(false);
    expect(fake.databases.has("polaris-thumbnails-ns2")).toBe(true);
    another.close();
  });

  it("is fine when the database does not exist", async () => {
    await expect(wipeThumbnails("never-opened")).resolves.toBeUndefined();
  });

  it("still lets the open caches go, and resolves, when the browser has no IndexedDB", async () => {
    const onGone = vi.fn();
    await openThumbnailDisk(NAMESPACE, onGone);
    vi.stubGlobal("indexedDB", undefined);

    await expect(wipeThumbnails(NAMESPACE)).resolves.toBeUndefined();

    expect(onGone).toHaveBeenCalledTimes(1);
  });

  it("fails with the error of the deletion, or a stable one when there is none", async () => {
    const failure = new Error("wipe refused");
    fake.controls.deleteFailure = { error: failure };
    await expect(wipeThumbnails(NAMESPACE)).rejects.toBe(failure);

    fake.controls.deleteFailure = { error: null };
    await expect(wipeThumbnails(NAMESPACE)).rejects.toThrow(
      "thumbnails_wipe_failed"
    );
  });

  it("does not wait for another tab that is slow to close: 3 s at most", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    fake.controls.blockDelete = true;
    let settled = false;

    const wiping = wipeThumbnails(NAMESPACE).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(2999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await wiping;

    expect(settled).toBe(true);
  });
});
