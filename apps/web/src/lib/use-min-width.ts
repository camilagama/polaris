import { useCallback, useSyncExternalStore } from "react";

function minWidthQuery(width: number): MediaQueryList | null {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
    ? window.matchMedia(`(min-width: ${width}px)`)
    : null;
}

/**
 * Whether the window is at least `width` CSS px wide, right from the first render and following it. For what must not
 * even be asked under a width: `display: none` hides an `<img>` but the browser still downloads it. With no window
 * (a render to a string) or no `matchMedia`, false: the narrow page, which asks for nothing.
 */
export function useMinWidth(width: number): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const query = minWidthQuery(width);
      query?.addEventListener("change", onChange);
      return () => query?.removeEventListener("change", onChange);
    },
    [width]
  );
  return useSyncExternalStore(
    subscribe,
    () => minWidthQuery(width)?.matches ?? false,
    () => false
  );
}
