import type { SaleListEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { type BootstrapSource, pullLocalChanges } from "./bootstrap";
import { FakeWriter } from "./test-support";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

function sourceWith(
  changes: { entityId: string; entityType: "product" | "sale"; seq: number }[]
) {
  const reads = { recentSales: 0 };
  const source: BootstrapSource = {
    getCursor: () => Promise.resolve("0"),
    page: () => Promise.resolve({ nextAfterId: null, rows: [] }),
    pull: (cursor, limit) => {
      const batch = changes.filter((change) => change.seq > Number(cursor));
      const page = batch.slice(0, limit);
      return Promise.resolve({
        changes: page,
        hasMore: batch.length > limit,
        nextCursor: String(page.at(-1)?.seq ?? cursor),
      });
    },
    recentSales: () => {
      reads.recentSales += 1;
      return Promise.resolve([] as SaleListEntryReadModel[]);
    },
  };
  return { reads, source };
}

describe("catching up when a sale changed on a page that is not the last", () => {
  it("still refreshes the recent sales once the log is exhausted", async () => {
    const { reads, source } = sourceWith([
      { entityId: uuid(1), entityType: "sale", seq: 1 },
      { entityId: uuid(2), entityType: "product", seq: 2 },
    ]);

    const cursor = await pullLocalChanges(source, new FakeWriter(), "0", {
      pullLimit: 1,
    });

    expect(cursor).toBe("2");
    expect(reads.recentSales).toBe(1);
  });

  it("leaves the recent sales alone when no page carried a sale", async () => {
    const { reads, source } = sourceWith([
      { entityId: uuid(1), entityType: "product", seq: 1 },
      { entityId: uuid(2), entityType: "product", seq: 2 },
    ]);

    await pullLocalChanges(source, new FakeWriter(), "0", { pullLimit: 1 });

    expect(reads.recentSales).toBe(0);
  });
});
