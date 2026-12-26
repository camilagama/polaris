/**
 * What `list-return.ts` keeps in the tab. Apart from the hook because the sign-out imports this module, and must not
 * pull the connection, which writes to the browser as it loads, into every screen that leaves the session.
 */
import { sessionStorageOrNull } from "../sales/sale-attempt-storage";
import { isRecord } from "./is-record";
import { type ListableStorage, storedKeys } from "./stored-keys";

const KEY_PREFIX = "polaris.lists.return.v1:";

/** What the person chose in a list; how a screen writes its filters in `filter` is the screen's own. */
export interface ListChoice {
  filter: string;
  query: string;
}

export interface ListOpening extends ListChoice {
  scrollY: number;
}

export interface StoredReturn extends ListOpening {
  list: string;
  organizationId: string;
  userId: string | null;
}

/** Set once what a session kept was erased: from then on, only a user the server names is written for. */
let erased = false;

export function wasErased(): boolean {
  return erased;
}

export function readStored(id: string | null): StoredReturn | null {
  if (id === null) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(
      sessionStorageOrNull()?.getItem(`${KEY_PREFIX}${id}`) ?? "null"
    );
  } catch {
    // storage blocked or a corrupted value
    return null;
  }
  if (!isRecord(value)) {
    return null;
  }
  const { filter, list, organizationId, query, scrollY, userId } = value;
  if (
    typeof filter !== "string" ||
    typeof list !== "string" ||
    typeof organizationId !== "string" ||
    typeof query !== "string" ||
    typeof scrollY !== "number"
  ) {
    return null;
  }
  return {
    filter,
    list,
    organizationId,
    query,
    scrollY,
    userId: typeof userId === "string" ? userId : null,
  };
}

/** False when it could not be kept: the list then opens clean on the way back. */
export function writeStored(id: string, stored: StoredReturn): boolean {
  try {
    sessionStorageOrNull()?.setItem(
      `${KEY_PREFIX}${id}`,
      JSON.stringify(stored)
    );
    return true;
  } catch {
    // storage blocked or full
    return false;
  }
}

export function removeStored(id: string): void {
  try {
    sessionStorageOrNull()?.removeItem(`${KEY_PREFIX}${id}`);
  } catch {
    // storage blocked
  }
}

/** The session is over: what was typed in any list of this tab goes. */
export function clearListReturns(store: ListableStorage | null): void {
  erased = true;
  try {
    for (const key of storedKeys(store, (name) =>
      name.startsWith(KEY_PREFIX)
    )) {
      store?.removeItem(key);
    }
  } catch {
    // storage blocked
  }
}
