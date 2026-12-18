import { describe, expect, it } from "vitest";
import type { SessionStore } from "./session-store";
import { createTabMemory } from "./tab-memory";

function fakeStore(
  overrides: Partial<SessionStore> = {}
): SessionStore & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    items,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
    ...overrides,
  };
}

const refuses = () => {
  throw new Error("storage refused");
};

describe("createTabMemory", () => {
  it("writes to the store and reads it back", () => {
    const memory = createTabMemory("k");
    const store = fakeStore();
    memory.write(store, "text");
    expect(store.items.get("k")).toBe("text");
    expect(memory.read(store)).toBe("text");
  });

  it("reads null when nothing was written", () => {
    expect(createTabMemory("k").read(fakeStore())).toBeNull();
  });

  it("reads the written text when setItem throws", () => {
    const memory = createTabMemory("k");
    const store = fakeStore({ setItem: refuses });
    memory.write(store, "text");
    expect(memory.read(store)).toBe("text");
  });

  it("reads the written text when getItem throws", () => {
    const memory = createTabMemory("k");
    const store = fakeStore({ getItem: refuses });
    memory.write(store, "text");
    expect(memory.read(store)).toBe("text");
  });

  it("keeps the copy of the page when the store has nothing", () => {
    const memory = createTabMemory("k");
    memory.write(fakeStore({ setItem: refuses }), "text");
    expect(memory.read(fakeStore())).toBe("text");
  });

  it("prefers what the store holds over the copy of the page", () => {
    const memory = createTabMemory("k");
    const store = fakeStore();
    memory.write(null, "copy");
    store.items.set("k", "stored");
    expect(memory.read(store)).toBe("stored");
  });

  it("forget clears the store and the copy of the page", () => {
    const memory = createTabMemory("k");
    const store = fakeStore();
    memory.write(store, "text");
    memory.forget(store);
    expect(store.items.has("k")).toBe(false);
    expect(memory.read(store)).toBeNull();
    expect(memory.read(null)).toBeNull();
  });

  it("forget clears the copy of the page when removeItem throws", () => {
    const memory = createTabMemory("k");
    const store = fakeStore({ removeItem: refuses });
    memory.write(store, "text");
    memory.forget(store);
    expect(memory.read(fakeStore())).toBeNull();
  });

  it("keeps two memories apart", () => {
    const first = createTabMemory("first");
    const second = createTabMemory("second");
    const store = fakeStore();
    first.write(store, "one");
    second.write(store, "two");
    expect(first.read(store)).toBe("one");
    expect(second.read(store)).toBe("two");
    first.forget(store);
    expect(first.read(store)).toBeNull();
    expect(second.read(store)).toBe("two");
  });

  it("keeps two memories of the same key apart in the page", () => {
    const first = createTabMemory("k");
    const second = createTabMemory("k");
    first.write(null, "one");
    expect(second.read(null)).toBeNull();
  });

  it("uses only the copy of the page when the store is null", () => {
    const memory = createTabMemory("k");
    memory.write(null, "text");
    expect(memory.read(null)).toBe("text");
    memory.forget(null);
    expect(memory.read(null)).toBeNull();
  });
});
