import { describe, expect, it } from "vitest";
import { type ListableStorage, storedKeys } from "./stored-keys";

function fakeStorage(entries: [string, string][]) {
  const data = new Map(entries);
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("storedKeys", () => {
  it("gives nothing when there is no storage", () => {
    expect(storedKeys(null, () => true)).toEqual([]);
  });

  it("gives nothing when the storage cannot list its keys", () => {
    const narrow: ListableStorage = {
      getItem: () => null,
      removeItem: () => undefined,
      setItem: () => undefined,
    };
    expect(storedKeys(narrow, () => true)).toEqual([]);
  });

  it("gives only the keys that pass the filter, in the storage's order", () => {
    const storage = fakeStorage([
      ["a.one", "1"],
      ["b.two", "2"],
      ["a.three", "3"],
      ["c.four", "4"],
      ["a.five", "5"],
    ]);
    expect(storedKeys(storage, (key) => key.startsWith("a."))).toEqual([
      "a.one",
      "a.three",
      "a.five",
    ]);
  });

  it("removes nothing", () => {
    const storage = fakeStorage([
      ["a.one", "1"],
      ["b.two", "2"],
    ]);
    storedKeys(storage, () => true);
    expect(storage.length).toBe(2);
    expect([...storage.data.keys()]).toEqual(["a.one", "b.two"]);
  });

  it("ignores a position whose key is null", () => {
    const storage = {
      ...fakeStorage([]),
      key: (index: number) => (index === 1 ? null : `k${index}`),
      length: 3,
    };
    expect(storedKeys(storage, () => true)).toEqual(["k0", "k2"]);
  });
});
