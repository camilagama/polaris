import type { KeyValueStore } from "./offline-runtime";

/** The small keys the offline runtime keeps in the browser; a blocked storage reads as empty and forgets nothing. */
export const browserKeyValues: KeyValueStore = {
  keys: () => {
    try {
      return Object.keys(window.localStorage);
    } catch {
      return [];
    }
  },
  read: (key) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  remove: (key) => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // storage unavailable: nothing to forget
    }
  },
  write: (key, value) => {
    window.localStorage.setItem(key, value);
  },
};
