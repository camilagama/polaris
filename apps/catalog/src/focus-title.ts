import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

/**
 * The links of the catalog swap the page without a reload, so nothing tells a screen reader that the page
 * changed and the focused link leaves the screen with the old page. After a change of page inside the
 * catalog the focus goes to the new page's title. The first load keeps the focus where the browser put it,
 * and the title is not a control, so it takes no focus ring (styles.css).
 */
export function useFocusTitleOnPageChange() {
  const page = useRouterState({
    select: (state) =>
      state.resolvedLocation
        ? `${state.resolvedLocation.pathname}${state.resolvedLocation.searchStr}`
        : null,
  });
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (page === null) {
      return;
    }
    const before = shown.current;
    shown.current = page;
    if (before === null || before === page) {
      return;
    }
    document
      .querySelector<HTMLElement>("main h1")
      ?.focus({ preventScroll: true });
  }, [page]);
}
