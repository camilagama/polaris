import {
  type FocusEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { focusIsLost } from "./focus";

interface FocusTitleWhenGone<T extends HTMLElement> {
  onBlur: (event: FocusEvent<HTMLElement>) => void;
  onFocus: () => void;
  /** The focus is known to be outside the controls: forget that one of them had it. */
  release: () => void;
  title: RefObject<T | null>;
}

/**
 * A control that leaves the page while it has the focus drops the focus on the
 * body, so a keyboard or screen reader user starts over from the top. This
 * sends the focus to the list's title instead, and only when the focus really
 * was dropped: a person who already moved to another field keeps it. The title
 * needs `tabIndex={-1}`. Two controls that go away at different moments each
 * use their own call and share the title through `sharedTitle`.
 */
export function useFocusTitleWhenGone<T extends HTMLElement>(
  visible: boolean,
  sharedTitle?: RefObject<T | null>
): FocusTitleWhenGone<T> {
  const ownTitle = useRef<T>(null);
  const title = sharedTitle ?? ownTitle;
  const held = useRef(false);
  useEffect(() => {
    if (visible || !held.current) {
      return;
    }
    held.current = false;
    if (focusIsLost()) {
      title.current?.focus({ preventScroll: true });
    }
  }, [visible, title]);
  const onFocus = useCallback(() => {
    held.current = true;
  }, []);
  // The browser also blurs a control that is disabled or removed under the focus, and the one that has it when the window loses the focus (another tab):
  // in that blur `document.activeElement` is still the control. None of these is the person leaving it.
  // `target`, not `currentTarget`: the handler may sit on a block that holds several controls, and it is the one that blurred that matters.
  const onBlur = useCallback((event: FocusEvent<HTMLElement>) => {
    const { target } = event;
    if (
      target.isConnected &&
      !(target as HTMLButtonElement).disabled &&
      document.activeElement !== target
    ) {
      held.current = false;
    }
  }, []);
  const release = useCallback(() => {
    held.current = false;
  }, []);
  return { onBlur, onFocus, release, title };
}
