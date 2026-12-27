import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Challenge } from "./turnstile";

/** The submit of a form with no connection: nothing leaves, not even by Enter. */
export function refuseSubmit(event: FormEvent) {
  event.preventDefault();
}

/**
 * The connection of a form with a challenge. A script that did not come across a drop is asked for again once on
 * the return; `blockedHidden` says that its "blocked" is not to be shown, because the cause may be the connection
 * and the message of the block asks for a reload, which would lose what was typed.
 */
export function useEntryConnection(challenge: Challenge): {
  blockedHidden: boolean;
  online: boolean;
} {
  const [online, setOnline] = useState(() => navigator.onLine);
  // the connection dropped and the script was neither there nor asked for again since
  const [owed, setOwed] = useState(() => !navigator.onLine);
  const asked = useRef<boolean>(false);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => {
      // a request that was on its way goes with this drop, so the next return may ask again
      asked.current = false;
      setOwed(true);
      setOnline(false);
    };
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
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

  return {
    blockedHidden: !online || (owed && state === "blocked"),
    online,
  };
}
