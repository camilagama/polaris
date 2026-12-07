import { useCallback, useState } from "react";
import { tryConnectionNow } from "../lib/browser-connection";

/**
 * The "Tentar agora" action of the offline notices: one attempt at a time, so a second click while the
 * first waits sends nothing; `trying` goes back to false when the attempt ends, however it ends.
 */
export function useTryConnection(): { trying: boolean; tryNow: () => void } {
  const [trying, setTrying] = useState(false);
  const tryNow = useCallback(() => {
    if (trying) {
      return;
    }
    setTrying(true);
    tryConnectionNow().finally(() => setTrying(false));
  }, [trying]);
  return { trying, tryNow };
}
