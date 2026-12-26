/**
 * Coming back to a list as it was: the search, the filter and the scroll of an entry of the history the person left by
 * a way the list itself offers, handed back by "voltar" or "avançar" of the browser. The entry holds only an opaque id;
 * what was chosen stays in `sessionStorage`, which the sign-out and the ended session clear (a search may be a name or a
 * phone), and never goes to the address. It is handed back once, in the same store and to the same person.
 */
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  dropNavigationState,
  keepNavigationState,
  readNavigationState,
} from "../app-shell/address";
import { sessionStorageOrNull } from "../sales/sale-attempt-storage";
import { browserSessionLookup } from "./browser-connection";
import { isRecord } from "./is-record";
import { isPlainClick } from "./plain-click";
import { type ListableStorage, storedKeys } from "./stored-keys";
import { uuidv7 } from "./uuidv7";

const KEY_PREFIX = "polaris.lists.return.v1:";
const MARK = "polarisListReturn";

/** What the person chose in a list; how a screen writes its filters in `filter` is the screen's own. */
export interface ListChoice {
  filter: string;
  query: string;
}

export interface ListOpening extends ListChoice {
  scrollY: number;
}

interface StoredReturn extends ListOpening {
  list: string;
  organizationId: string;
  userId: string | null;
}

/** Set once what a session kept was erased: from then on, only a user the server names is written for. */
let erased = false;

function markedId(): string | null {
  const id = readNavigationState(MARK);
  return typeof id === "string" ? id : null;
}

function readStored(id: string | null): StoredReturn | null {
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

/** Takes the mark out of the current entry, and what it pointed at out of the tab. */
function forgetMarked(): void {
  const id = markedId();
  if (id === null) {
    return;
  }
  dropNavigationState(MARK);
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

/** At the start of the page: a reload keeps `history.state`, and must open the list as the menu opens it. */
export function forgetListReturnOnReload(): void {
  const [navigation] = performance.getEntriesByType("navigation");
  if (navigation && "type" in navigation && navigation.type === "reload") {
    forgetMarked();
  }
}

/** The user the server says is signed in; `null` when it says nobody is, `undefined` when it could not be asked. */
async function signedInUser(): Promise<string | null | undefined> {
  try {
    const { body, status } = await browserSessionLookup.read({ fresh: true });
    if (status === 401 || status === 403 || body === null) {
      return null;
    }
    const user = isRecord(body) ? body.user : undefined;
    const id = isRecord(user) ? user.id : undefined;
    return typeof id === "string" ? id : undefined;
  } catch {
    // no answer: who is here could not be asked
  }
}

/** Whether what was kept may be shown to whoever is here now. */
function isForThisPerson(
  stored: StoredReturn,
  asked: string | null | undefined
): boolean {
  if (asked === null) {
    return false;
  }
  // when the server cannot be asked, the last user it named in this page stands in
  const current = asked ?? browserSessionLookup.lastUserId();
  return current === undefined || current === stored.userId;
}

/**
 * For the screen of a list. `opening` is what the list opens with: `null`, clean; `undefined`, not known yet (only on
 * the step back to an entry that was left, while the server says who is signed in); otherwise what was left there.
 * `remember` keeps the choice right before the list is left; `rememberOnLink` does it for a plain click on a link of the
 * list. Both write in the current entry of the history, so they need it to be the list's: a dialog on the phone has an
 * entry of its own, and a way out of a dialog calls `remember` after that entry is gone.
 */
export function useListReturn(list: string, organizationId: string) {
  const isMine = useCallback(
    (stored: StoredReturn | null): stored is StoredReturn =>
      stored?.list === list && stored.organizationId === organizationId,
    [list, organizationId]
  );
  const [found] = useState(() => isMine(readStored(markedId())));
  const [opening, setOpening] = useState<ListOpening | null | undefined>(
    found ? undefined : null
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: decided once, for the entry the list was opened at
  useEffect(() => {
    if (!found) {
      forgetMarked();
      return;
    }
    let live = true;
    signedInUser().then((asked) => {
      if (!live) {
        return;
      }
      // read again: the session may have ended while the server was asked
      const stored = readStored(markedId());
      forgetMarked();
      if (asked === null) {
        clearListReturns(sessionStorageOrNull());
      }
      setOpening(
        isMine(stored) && isForThisPerson(stored, asked)
          ? {
              filter: stored.filter,
              query: stored.query,
              scrollY: stored.scrollY,
            }
          : null
      );
    });
    return () => {
      live = false;
    };
  }, []);

  const remember = useCallback(
    ({ filter, query }: ListChoice) => {
      const userId = browserSessionLookup.lastUserId() ?? null;
      // the list may still be on screen after its session ended
      if (erased && userId === null) {
        return;
      }
      const id = uuidv7();
      const stored: StoredReturn = {
        filter,
        list,
        organizationId,
        query,
        scrollY: Math.round(window.scrollY),
        userId,
      };
      try {
        sessionStorageOrNull()?.setItem(
          `${KEY_PREFIX}${id}`,
          JSON.stringify(stored)
        );
      } catch {
        // storage blocked or full: the list opens clean on the way back
        return;
      }
      keepNavigationState(MARK, id);
    },
    [list, organizationId]
  );

  const rememberOnLink = useCallback(
    (event: MouseEvent<Element>, choice: ListChoice) => {
      const link =
        event.target instanceof Element ? event.target.closest("a") : null;
      if (
        link &&
        isPlainClick(event) &&
        !link.target &&
        !link.hasAttribute("download") &&
        link.origin === window.location.origin &&
        link.pathname !== window.location.pathname
      ) {
        remember(choice);
      }
    },
    [remember]
  );

  return { opening, remember, rememberOnLink };
}

/** Puts the scroll where it was, once the rows are on screen. */
export function useScrollBackOnce(listReady: boolean, scrollY: number): void {
  const pending = useRef(scrollY);
  useEffect(() => {
    if (listReady && pending.current > 0) {
      window.scrollTo({ top: pending.current });
      pending.current = 0;
    }
  }, [listReady]);
}
