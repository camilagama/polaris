import type { SessionStore } from "./session-store";

export interface TabMemory {
  /** Drops the text from the page's memory and from the store. */
  forget: (store: SessionStore | null) => void;
  /** The text in the store; the page's copy when the store has none, refuses the read, or is null. */
  read: (store: SessionStore | null) => string | null;
  /** Keeps the text in the page's memory first, so a store that refuses the write still has it carried. */
  write: (store: SessionStore | null, text: string) => void;
}

/**
 * A value kept for this tab only: in the tab's `sessionStorage` (the menu's links load the page again, so the page's
 * memory alone would not carry it to the next screen) and in a copy in the page's memory, for where the browser
 * refuses the storage. Each memory keeps its own copy.
 */
export function createTabMemory(key: string): TabMemory {
  let inMemory: string | null = null;
  return {
    forget(store) {
      inMemory = null;
      try {
        store?.removeItem(key);
      } catch {
        // nothing kept, nothing to drop
      }
    },
    read(store) {
      try {
        return store?.getItem(key) ?? inMemory;
      } catch {
        return inMemory;
      }
    },
    write(store, text) {
      inMemory = text;
      try {
        store?.setItem(key, text);
      } catch {
        // the page's memory still has it
      }
    },
  };
}
