import { describe, expect, it } from "vitest";
import type { PreferenceStorage } from "./current-organization-model";
import {
  clearStockSettingsCaches,
  readStockSettingsCache,
} from "./stock-settings-cache";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const KEY = `polaris.offline.stockSettings.${ORG}`;

function storageHolding(text: string, removeItem: (key: string) => void) {
  const storage: PreferenceStorage & Pick<Storage, "key" | "length"> = {
    getItem: (key) => (key === KEY ? text : null),
    key: (index) => (index === 0 ? KEY : null),
    length: 1,
    removeItem,
    setItem: () => undefined,
  };
  return storage;
}

const refuse = () => {
  throw new Error("blocked");
};

describe("the stock alert limit kept on the device, when removal is blocked", () => {
  it("reads a copy that is not valid as missing even if the storage refuses to drop it", () => {
    expect(
      readStockSettingsCache(storageHolding("{oops", refuse), ORG)
    ).toBeNull();
    expect(
      readStockSettingsCache(
        storageHolding('{"lowStockThreshold":0}', refuse),
        ORG
      )
    ).toBeNull();
  });

  it("does not throw when the session ends and the storage refuses to remove a copy", () => {
    expect(() =>
      clearStockSettingsCaches(storageHolding("{}", refuse))
    ).not.toThrow();
  });
});

describe("the stock alert limit read back", () => {
  it("gives only what the contract describes, not other keys that were in the text", () => {
    const storage = storageHolding(
      '{"lowStockThreshold":3,"other":"x"}',
      () => undefined
    );

    expect(readStockSettingsCache(storage, ORG)).toStrictEqual({
      lowStockThreshold: 3,
    });
  });
});
