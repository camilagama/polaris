import { describe, expect, it, vi } from "vitest";
import { deleteObjectsUnderPrefix } from "./storage-prefix";

interface Page {
  cursor?: string;
  objects: { key: string; uploaded: Date }[];
  truncated: boolean;
}

const uploaded = new Date("2026-10-17T12:00:00.000Z");
const object = (key: string) => ({ key, uploaded });

function scriptedBucket(pages: Page[]) {
  const list = vi.fn(
    (_options: { cursor?: string; limit?: number; prefix: string }) =>
      Promise.resolve(pages.shift() ?? { objects: [], truncated: false })
  );
  const remove = vi.fn((_keys: string | string[]) => Promise.resolve());
  return { bucket: { delete: remove, list } as never, list, remove };
}

describe("how deleteObjectsUnderPrefix pages through a prefix", () => {
  it("asks R2 for pages of 1000 under the prefix", async () => {
    const { bucket, list } = scriptedBucket([
      { objects: [object("p/a")], truncated: false },
    ]);

    await deleteObjectsUnderPrefix(bucket, "p/");

    expect(list).toHaveBeenCalledWith({ limit: 1000, prefix: "p/" });
  });

  it("stops at a truncated page that carries no cursor instead of listing the first page again", async () => {
    const { bucket, list, remove } = scriptedBucket([
      { objects: [object("p/a")], truncated: true },
      { objects: [object("p/b")], truncated: false },
    ]);

    const removed = await deleteObjectsUnderPrefix(bucket, "p/");

    expect(removed).toBe(1);
    expect(list).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("stops at a page that is not truncated even if it carries a cursor", async () => {
    const { bucket, list, remove } = scriptedBucket([
      { cursor: "p/a", objects: [object("p/a")], truncated: false },
      { objects: [object("p/b")], truncated: false },
    ]);

    const removed = await deleteObjectsUnderPrefix(bucket, "p/");

    expect(removed).toBe(1);
    expect(list).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("follows the cursor of a truncated page to the next one", async () => {
    const { bucket, list } = scriptedBucket([
      { cursor: "p/a", objects: [object("p/a")], truncated: true },
      { objects: [object("p/b")], truncated: false },
    ]);

    const removed = await deleteObjectsUnderPrefix(bucket, "p/");

    expect(removed).toBe(2);
    expect(list).toHaveBeenNthCalledWith(2, {
      cursor: "p/a",
      limit: 1000,
      prefix: "p/",
    });
  });
});
