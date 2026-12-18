import type { PreferenceStorage } from "./current-organization-model";

/** The browser storage also lists its keys; a narrower fake may not. */
export type ListableStorage = PreferenceStorage &
  Partial<Pick<Storage, "key" | "length">>;

/**
 * The keys of the storage that pass `matches`, in the storage's order; empty when it cannot list its keys. It only
 * reads: whoever calls removes afterwards, with the list ready, because removing while walking shifts the indexes.
 */
export function storedKeys(
  storage: ListableStorage | null,
  matches: (key: string) => boolean
): string[] {
  if (
    !storage ||
    typeof storage.key !== "function" ||
    typeof storage.length !== "number"
  ) {
    return [];
  }
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (typeof key === "string" && matches(key)) {
      keys.push(key);
    }
  }
  return keys;
}
