import type { SyncChangeReadModel } from "@polaris/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  type BootstrapCollectionName,
  type BootstrapSource,
  bootstrapLocalStore,
  type LocalSyncMeta,
  type LocalWriter,
  pullLocalChanges,
} from "./bootstrap";

const AT = "2026-10-14T12:00:00.000Z";
const FIRST_READY_AT = "2026-10-01T09:00:00.000Z";
const now = () => new Date(AT);

type Rows = Partial<Record<BootstrapCollectionName, Array<{ id?: string }>>>;

const change = (
  entityType: SyncChangeReadModel["entityType"],
  entityId: string,
  seq: number
): SyncChangeReadModel => ({ entityId, entityType, seq });

/** What the server answers (`server`) and what the device already holds (`local`). */
function harness(
  options: {
    changes?: SyncChangeReadModel[];
    local?: Partial<Record<BootstrapCollectionName, string[]>>;
    meta?: LocalSyncMeta | null;
    server?: Rows;
  } = {}
) {
  const server = options.server ?? {};
  const local = options.local ?? {};
  let meta = options.meta ?? null;
  const metas: LocalSyncMeta[] = [];
  const recentSales = vi.fn(() => Promise.resolve([]));
  const source = {
    getCursor: () => Promise.resolve("0"),
    page: (
      collection: BootstrapCollectionName,
      request: { ids?: string[] }
    ) => {
      const all = server[collection] ?? [];
      const wanted = request.ids;
      const rows = wanted
        ? all.filter((row) =>
            wanted.includes(
              String(
                collection === "variants"
                  ? (row as { productId?: string }).productId
                  : row.id
              )
            )
          )
        : all;
      return Promise.resolve({ nextAfterId: null, rows });
    },
    pull: () =>
      Promise.resolve({
        changes: options.changes ?? [],
        hasMore: false,
        nextCursor: "1",
      }),
    recentSales,
  } as unknown as BootstrapSource;
  const remove = vi.fn(() => Promise.resolve());
  const writer = {
    keys: (collection: BootstrapCollectionName) =>
      Promise.resolve(local[collection] ?? []),
    readMeta: () => Promise.resolve(meta),
    remove,
    replaceRecentSales: () => Promise.resolve(),
    upsert: () => Promise.resolve(),
    variantKeysOfProducts: () => Promise.resolve(local.variants ?? []),
    writeMeta: (next: LocalSyncMeta) => {
      meta = next;
      metas.push(next);
      return Promise.resolve();
    },
  } as unknown as LocalWriter;
  return { metas, recentSales, remove, source, writer };
}

const metaOf = (
  status: LocalSyncMeta["status"],
  bootstrappedAt: string | null
): LocalSyncMeta => ({
  bootstrappedAt,
  cursor: "0",
  status,
  updatedAt: "2026-10-01T09:00:00.000Z",
  version: 1,
});

describe("the sync meta while the device catches up", () => {
  it("keeps the first time the store was ready, and stays ready", async () => {
    const { metas, source, writer } = harness({
      meta: metaOf("ready", FIRST_READY_AT),
    });

    await pullLocalChanges(source, writer, "0", { now });

    expect(metas.at(-1)).toMatchObject({
      bootstrappedAt: FIRST_READY_AT,
      cursor: "1",
      status: "ready",
      updatedAt: AT,
    });
  });

  it("has no ready time while the snapshot is still in progress", async () => {
    const { metas, source, writer } = harness({
      meta: metaOf("bootstrapping", null),
    });

    await pullLocalChanges(source, writer, "0", { now });

    expect(metas.at(-1)).toMatchObject({
      bootstrappedAt: null,
      status: "bootstrapping",
    });
  });
});

describe("what the device drops after reading the server", () => {
  it("drops nothing when the server and the device hold the same rows", async () => {
    const { remove, source, writer } = harness({
      local: { categories: ["c-1"], customers: ["u-1"], products: ["p-1"] },
      server: {
        categories: [{ id: "c-1" }],
        customers: [{ id: "u-1" }],
        products: [{ id: "p-1" }],
      },
    });

    await bootstrapLocalStore(source, writer, { now });

    expect(remove).not.toHaveBeenCalled();
  });

  it("drops the rows the server no longer has", async () => {
    const { remove, source, writer } = harness({
      local: { categories: ["c-1", "c-old"] },
      server: { categories: [{ id: "c-1" }] },
    });

    await bootstrapLocalStore(source, writer, { now });

    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith("categories", ["c-old"]);
  });

  it("drops nothing when a changed row is still on the server", async () => {
    const { remove, source, writer } = harness({
      changes: [change("category", "c-1", 1)],
      server: { categories: [{ id: "c-1" }] },
    });

    await pullLocalChanges(source, writer, "0", { now });

    expect(remove).not.toHaveBeenCalled();
  });

  it("drops a changed row the server no longer has", async () => {
    const { remove, source, writer } = harness({
      changes: [change("category", "c-2", 1)],
    });

    await pullLocalChanges(source, writer, "0", { now });

    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith("categories", ["c-2"]);
  });

  it("drops nothing when the variants of a changed product are all still there", async () => {
    const { remove, source, writer } = harness({
      changes: [change("product", "p-1", 1)],
      local: { variants: ["v-1"] },
      server: {
        products: [{ id: "p-1" }],
        variants: [{ id: "v-1", productId: "p-1" } as { id: string }],
      },
    });

    await pullLocalChanges(source, writer, "0", { now });

    expect(remove).not.toHaveBeenCalledWith("variants", expect.anything());
  });

  it("drops the variants of a changed product that the server no longer has", async () => {
    const { remove, source, writer } = harness({
      changes: [change("product", "p-1", 1)],
      local: { variants: ["v-1", "v-old"] },
      server: {
        products: [{ id: "p-1" }],
        variants: [{ id: "v-1", productId: "p-1" } as { id: string }],
      },
    });

    await pullLocalChanges(source, writer, "0", { now });

    expect(remove).toHaveBeenCalledWith("variants", ["v-old"]);
  });
});

describe("when the recent sales are read again", () => {
  it("does not read them for changes that cannot touch a sale", async () => {
    const { recentSales, source, writer } = harness({
      changes: [change("product", "p-1", 1), change("category", "c-1", 2)],
    });

    await pullLocalChanges(source, writer, "0", { now });

    expect(recentSales).not.toHaveBeenCalled();
  });

  it("reads them once when only one of the changes is a sale", async () => {
    const { recentSales, source, writer } = harness({
      changes: [change("product", "p-1", 1), change("sale", "s-1", 2)],
    });

    await pullLocalChanges(source, writer, "0", { now });

    expect(recentSales).toHaveBeenCalledTimes(1);
  });

  it("reads them when a customer changed alongside other changes, because the sales carry the name", async () => {
    const { recentSales, source, writer } = harness({
      changes: [change("product", "p-1", 1), change("customer", "u-1", 2)],
    });

    await pullLocalChanges(source, writer, "0", { now });

    expect(recentSales).toHaveBeenCalledTimes(1);
  });
});
