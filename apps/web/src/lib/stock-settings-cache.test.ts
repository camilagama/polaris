import { describe, expect, it } from "vitest";
import type { PreferenceStorage } from "./current-organization-model";
import {
  clearStockSettingsCaches,
  readStockSettingsCache,
  writeStockSettingsCache,
} from "./stock-settings-cache";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const OTHER = "0199c2d0-0000-7000-8000-00000000a002";
const KEY = `polaris.offline.stockSettings.${ORG}`;

function memoryStorage() {
  const values = new Map<string, string>();
  const storage: PreferenceStorage & Pick<Storage, "key" | "length"> = {
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
  return { storage, values };
}

describe("the stock alert limit kept on the device", () => {
  it("reads back what was written, per organization, under the key of the organization", () => {
    const { storage, values } = memoryStorage();
    writeStockSettingsCache(storage, ORG, { lowStockThreshold: 3 });
    writeStockSettingsCache(storage, OTHER, { lowStockThreshold: null });

    expect(values.get(KEY)).toBe('{"lowStockThreshold":3}');
    expect(readStockSettingsCache(storage, ORG)).toEqual({
      lowStockThreshold: 3,
    });
    expect(readStockSettingsCache(storage, OTHER)).toEqual({
      lowStockThreshold: null,
    });
  });

  it("has nothing for an organization that was never read", () => {
    const { storage } = memoryStorage();
    expect(readStockSettingsCache(storage, ORG)).toBeNull();
    expect(readStockSettingsCache(null, ORG)).toBeNull();
  });

  it.each([
    ["not JSON", "{oops"],
    ["not an object", "3"],
    ["a limit of 0", '{"lowStockThreshold":0}'],
    ["a limit over 9999", '{"lowStockThreshold":10000}'],
    ["a fractional limit", '{"lowStockThreshold":2.5}'],
    ["a text limit", '{"lowStockThreshold":"3"}'],
    ["no limit at all", "{}"],
  ])("drops a copy that is %s", (_name, text) => {
    const { storage, values } = memoryStorage();
    values.set(KEY, text);

    expect(readStockSettingsCache(storage, ORG)).toBeNull();
    expect(values.has(KEY)).toBe(false);
  });

  it("forgets every organization's limit and nothing else", () => {
    const { storage, values } = memoryStorage();
    writeStockSettingsCache(storage, ORG, { lowStockThreshold: 3 });
    writeStockSettingsCache(storage, OTHER, { lowStockThreshold: 5 });
    values.set("polaris.offline.paymentProfiles.x", "[]");

    clearStockSettingsCaches(storage);

    expect([...values.keys()]).toEqual(["polaris.offline.paymentProfiles.x"]);
  });

  it("survives a blocked storage", () => {
    const blocked: PreferenceStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() =>
      writeStockSettingsCache(blocked, ORG, { lowStockThreshold: 3 })
    ).not.toThrow();
    expect(readStockSettingsCache(blocked, ORG)).toBeNull();
    expect(() => clearStockSettingsCaches(blocked)).not.toThrow();
  });
});
