import { describe, expect, it, vi } from "vitest";
import { readMediaThumbs } from "./media-thumbs";

const ids = Array.from(
  { length: 20 },
  (_, index) => `0199c2d0-0000-7000-8000-${String(index).padStart(12, "0")}`
);

function objectOf(bytes: number[]) {
  return {
    arrayBuffer: () => Promise.resolve(new Uint8Array(bytes).buffer),
  };
}

describe("readMediaThumbs pool", () => {
  it("stops taking ids once a read has failed, so a failed request does not keep reading the bucket", async () => {
    let calls = 0;
    const get = vi.fn(() => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error("r2 unavailable"))
        : Promise.resolve(objectOf([1]));
    });

    await expect(
      readMediaThumbs({
        authorizedIds: new Set(ids),
        bucket: { get } as never,
        ids,
      })
    ).rejects.toThrow("r2 unavailable");
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(get).toHaveBeenCalledTimes(6);
  });

  it("keeps at most six reads open at once however many ids come", async () => {
    let open = 0;
    let peak = 0;
    const get = vi.fn(async () => {
      open += 1;
      peak = Math.max(peak, open);
      await Promise.resolve();
      open -= 1;
      return objectOf([1]);
    });

    const read = await readMediaThumbs({
      authorizedIds: new Set(ids),
      bucket: { get } as never,
      ids,
    });

    expect(peak).toBe(6);
    expect(read.entries).toHaveLength(20);
  });
});
