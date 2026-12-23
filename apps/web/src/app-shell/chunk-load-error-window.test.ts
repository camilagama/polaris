import { describe, expect, it, vi } from "vitest";
import { reloadOnceForChunkError } from "./chunk-load-error";

const NOW = Date.parse("2026-10-28T15:00:00.000Z");

function reloadedAt(last: number) {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  reloadOnceForChunkError(storage, last, () => undefined);
  return storage;
}

describe("how long a second missing piece is not answered with a reload", () => {
  it.each([
    { after: 9999, reloads: false },
    { after: 10_000, reloads: true },
  ])("$after ms after the reload: reloads $reloads", ({ after, reloads }) => {
    const reload = vi.fn();

    const reloaded = reloadOnceForChunkError(
      reloadedAt(NOW),
      NOW + after,
      reload
    );

    expect(reloaded).toBe(reloads);
    expect(reload).toHaveBeenCalledTimes(reloads ? 1 : 0);
  });
});
