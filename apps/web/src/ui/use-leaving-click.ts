import { type MouseEvent, useCallback, useRef } from "react";
import { isPlainClick } from "@/lib/plain-click";
import { dialogEntries } from "@/ui/dialog-history";

/**
 * The click of a link that leaves the place inside the app: `leave` closes what is open (a dialog keeps its draft),
 * and `go` runs after the render that closed it and after the step back that takes its entry out of the history. A new
 * tab or window asked by a key or the middle button keeps the browser's own way, and a second tap while the first
 * one is on its way does not run it twice.
 */
export function useLeavingClick(
  leave: (() => void) | undefined,
  go: () => void
): (event: MouseEvent<HTMLAnchorElement>) => void {
  const going = useRef<boolean>(false);
  const leaveRef = useRef(leave);
  const goRef = useRef(go);
  leaveRef.current = leave;
  goRef.current = go;
  return useCallback((event: MouseEvent<HTMLAnchorElement>) => {
    if (!isPlainClick(event)) {
      return;
    }
    event.preventDefault();
    if (going.current) {
      return;
    }
    going.current = true;
    leaveRef.current?.();
    window.setTimeout(() => {
      dialogEntries().afterSteps(() => {
        goRef.current();
        going.current = false;
      });
    }, 0);
  }, []);
}
