import { describe, expect, it, vi } from "vitest";
import { reloadOnceForChunkError } from "./chunk-load-error";

function storageWith(initial: string | null) {
  const values = new Map<string, string>();
  return {
    getItem: () => initial,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    values,
  };
}

describe("reloading once for a failed download, with nothing kept before", () => {
  it("reloads and keeps the moment, even when the clock reads a time shorter than the window", () => {
    const storage = storageWith(null);
    const reload = vi.fn();

    expect(reloadOnceForChunkError(storage, 5000, reload)).toBe(true);

    expect(reload).toHaveBeenCalledTimes(1);
    expect([...storage.values.values()]).toEqual(["5000"]);
  });

  it("reloads when the kept moment is 0", () => {
    const reload = vi.fn();

    expect(reloadOnceForChunkError(storageWith("0"), 5000, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
