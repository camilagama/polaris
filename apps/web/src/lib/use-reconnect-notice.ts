import { useEffect, useRef, useState } from "react";

export const CHART_CONNECTION_BACK =
  "A conexão voltou. O gráfico não abriu. Use “Tentar novamente”.";

/**
 * The words a live region gets only when the connection comes back while the failure is still on screen: it starts
 * empty, stays empty when the failure opens with a connection, and empties again when the connection drops, so the
 * next return is spoken again.
 */
export function useReconnectNotice(online: boolean, notice: string): string {
  const wasOnline = useRef(online);
  const [back, setBack] = useState(false);
  useEffect(() => {
    if (wasOnline.current === online) {
      return;
    }
    setBack(online && !wasOnline.current);
    wasOnline.current = online;
  }, [online]);
  return back ? notice : "";
}
