import {
  type Dispatch,
  type FormEvent,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { CHALLENGE_BLOCKED, CHALLENGE_BLOCKED_LINK } from "./password-texts";
import type { Challenge } from "./turnstile";

/** The submit of a form with no connection: nothing leaves, not even by Enter. */
export function refuseSubmit(event: FormEvent) {
  event.preventDefault();
}

/**
 * The connection of a form with a challenge. A script that did not come across a drop is asked for again once on
 * the return; `blockedHidden` says that its "blocked" is not to be shown, because the cause may be the connection
 * and the message of the block asks for a reload, which would lose what was typed. For the same reason a drop takes
 * that message out of the form's alert, for good. `loading` says that the script is on its way with the connection
 * up: `again` after a drop, when the button was already focusable and `disabled` would take the focus from it.
 * `watchDrops`, called when a submit starts, answers whether the
 * connection went at any time since, even if it is already back.
 */
export function useEntryConnection(
  challenge: Challenge,
  setAlert: Dispatch<SetStateAction<string | null>>
): {
  blockedHidden: boolean;
  loading: "again" | "first" | null;
  online: boolean;
  watchDrops: () => () => boolean;
} {
  const [online, setOnline] = useState(() => navigator.onLine);
  // the connection dropped and the script was neither there nor asked for again since
  const [owed, setOwed] = useState(() => !navigator.onLine);
  const [dropped, setDropped] = useState(() => !navigator.onLine);
  const asked = useRef<boolean>(false);
  const drops = useRef(0);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => {
      drops.current += 1;
      // what was asked for before this drop does not count for the next return
      asked.current = false;
      setAlert((alert) =>
        alert === CHALLENGE_BLOCKED || alert === CHALLENGE_BLOCKED_LINK
          ? null
          : alert
      );
      setDropped(true);
      setOwed(true);
      setOnline(false);
    };
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [setAlert]);

  const watchDrops = useCallback(() => {
    const before = drops.current;
    return () => drops.current !== before || !navigator.onLine;
  }, []);

  const { retry, state } = challenge;
  useEffect(() => {
    if (!(online && owed)) {
      return;
    }
    if (state === "blocked") {
      if (!asked.current) {
        asked.current = true;
        retry();
      }
      return;
    }
    // a load that started before the return may still fail: it is owed until it ends
    if (state === "loading" && !asked.current) {
      return;
    }
    asked.current = false;
    setOwed(false);
  }, [online, owed, retry, state]);

  let loading: "again" | "first" | null = null;
  if (online && state === "loading") {
    loading = dropped ? "again" : "first";
  }

  return {
    blockedHidden: !online || (owed && state === "blocked"),
    loading,
    online,
    watchDrops,
  };
}
