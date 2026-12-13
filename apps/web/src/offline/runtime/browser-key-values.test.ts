import { afterEach, describe, expect, it } from "vitest";
import { browserKeyValues } from "./browser-key-values";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

afterEach(() => {
  if (originalWindow) {
    Object.defineProperty(globalThis, "window", originalWindow);
  } else {
    Reflect.deleteProperty(globalThis, "window");
  }
});

function installWindow(localStorage: Storage | (() => Storage)) {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value:
      typeof localStorage === "function"
        ? {
            get localStorage(): Storage {
              return localStorage();
            },
          }
        : { localStorage },
  });
}

function fakeStorage(): Storage {
  const held = new Map<string, string>();
  const storage = {};
  const methods = {
    getItem: (key: string) => held.get(key) ?? null,
    removeItem: (key: string) => {
      held.delete(key);
      Reflect.deleteProperty(storage, key);
    },
    setItem: (key: string, value: string) => {
      held.set(key, value);
      Object.defineProperty(storage, key, {
        configurable: true,
        enumerable: true,
        value,
      });
    },
  };
  for (const [name, method] of Object.entries(methods)) {
    Object.defineProperty(storage, name, { configurable: true, value: method });
  }
  return storage as Storage;
}

function blockedStorage(): Storage {
  throw new Error("SecurityError");
}

describe("browserKeyValues", () => {
  it("writes, reads, lists and removes keys in the browser storage", () => {
    installWindow(fakeStorage());

    expect(browserKeyValues.keys?.()).toEqual([]);
    expect(browserKeyValues.read("a")).toBeNull();

    browserKeyValues.write("a", "1");
    browserKeyValues.write("b", "2");
    expect(browserKeyValues.read("a")).toBe("1");
    expect(browserKeyValues.keys?.()).toEqual(["a", "b"]);

    browserKeyValues.remove("a");
    expect(browserKeyValues.read("a")).toBeNull();
    expect(browserKeyValues.keys?.()).toEqual(["b"]);
  });

  it("a blocked storage reads as empty and forgets nothing without throwing", () => {
    installWindow(blockedStorage);

    expect(browserKeyValues.keys?.()).toEqual([]);
    expect(browserKeyValues.read("x")).toBeNull();
    expect(() => browserKeyValues.remove("x")).not.toThrow();
  });

  it("a blocked storage lets the write error rise so nothing is taken as saved", () => {
    installWindow(blockedStorage);

    expect(() => browserKeyValues.write("x", "1")).toThrow("SecurityError");
  });
});
