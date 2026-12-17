import { type FocusEvent, useCallback, useEffect, useRef } from "react";

export interface LoadMoreTitleFocus {
  onBlur: (event: FocusEvent<HTMLElement>) => void;
  onFocus: () => void;
}

const DEFAULT_CONTROL_SELECTOR = "button:not(:disabled)";

interface LoadMoreFocusInput {
  /** What counts as a control of a row, for a list whose rows open through a link; the first match in the row takes the focus. */
  controlSelector?: string;
  failed: boolean;
  loading: boolean;
  pageFocus: LoadMoreTitleFocus | undefined;
  rowCount: number;
  rowSelector: string;
}

/**
 * "Carregar mais" never drops the focus: it stays `aria-disabled` while the page is read, so it keeps the focus, and
 * when the rows arrive the focus goes to the first control of the first new row, only if it was still on the button
 * (a person who moved to a filter keeps it there). A failed read leaves it on the button; a page with no new row
 * leaves it to the page's title hook. Put `root` on the element that holds the rows and `onBlur`/`onFocus` on the button.
 */
export function useLoadMoreFocus({
  controlSelector = DEFAULT_CONTROL_SELECTOR,
  failed,
  loading,
  pageFocus,
  rowCount,
  rowSelector,
}: LoadMoreFocusInput) {
  const root = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const rowsBefore = useRef(0);
  const wasLoading = useRef<boolean>(false);
  useEffect(() => {
    if (loading) {
      rowsBefore.current = rowCount;
    } else if (wasLoading.current && !failed && held.current) {
      const row =
        root.current?.querySelectorAll(rowSelector)[rowsBefore.current];
      const control = row?.querySelector<HTMLElement>(controlSelector);
      held.current = false;
      control?.focus();
    }
    wasLoading.current = loading;
  }, [controlSelector, failed, loading, rowCount, rowSelector]);
  const onFocus = useCallback(() => {
    held.current = true;
    pageFocus?.onFocus();
  }, [pageFocus]);
  const onBlur = useCallback(
    (event: FocusEvent<HTMLButtonElement>) => {
      const target = event.currentTarget;
      // The button can still be `disabled` during a command (Despesas), and the window that loses the focus (another tab)
      // blurs it while `document.activeElement` is still the button: neither is the person leaving it.
      if (
        target.isConnected &&
        !target.disabled &&
        document.activeElement !== target
      ) {
        held.current = false;
      }
      pageFocus?.onBlur(event);
    },
    [pageFocus]
  );
  return { onBlur, onFocus, root };
}
