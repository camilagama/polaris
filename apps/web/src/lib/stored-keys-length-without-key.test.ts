import { describe, expect, it } from "vitest";
import { type ListableStorage, storedKeys } from "./stored-keys";

describe("storedKeys without a key reader", () => {
  it("gives nothing when the storage has a length but cannot read a key by position", () => {
    const lengthOnly: ListableStorage = {
      getItem: () => null,
      length: 2,
      removeItem: () => undefined,
      setItem: () => undefined,
    };

    expect(storedKeys(lengthOnly, () => true)).toEqual([]);
  });
});
