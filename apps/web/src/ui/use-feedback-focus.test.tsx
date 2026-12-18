// @vitest-environment happy-dom
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useFeedbackFocus } from "./use-feedback-focus";

let host: HTMLElement;
let root: Root;
let focus: () => void;
const seen: (() => void)[] = [];

function Screen() {
  const ref = useRef<HTMLDivElement>(null);
  focus = useFeedbackFocus(ref);
  seen.push(focus);
  return (
    <div>
      <button type="button">outside</button>
      <div data-notice="" ref={ref} tabIndex={-1}>
        notice
      </div>
    </div>
  );
}

const notice = () => {
  const found = host.querySelector<HTMLElement>("[data-notice]");
  if (!found) {
    throw new Error("notice not rendered");
  }
  return found;
};

const outside = () => {
  const found = host.querySelector("button");
  if (!found) {
    throw new Error("button not rendered");
  }
  return found;
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  seen.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<Screen />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("useFeedbackFocus", () => {
  it("focuses nothing until it is called", () => {
    expect(document.activeElement).not.toBe(notice());
    outside().focus();
    act(() => root.render(<Screen />));
    expect(document.activeElement).toBe(outside());
  });

  it("does not take the focus back on a render that was not asked for", () => {
    act(() => focus());
    outside().focus();
    act(() => root.render(<Screen />));
    expect(document.activeElement).toBe(outside());
  });

  it("focuses the element after the render once it is called", () => {
    outside().focus();
    act(() => focus());
    expect(document.activeElement).toBe(notice());
  });

  it("focuses again on a second call in a row", () => {
    act(() => focus());
    outside().focus();
    act(() => focus());
    expect(document.activeElement).toBe(notice());
  });

  it("focuses again when called twice in the same act", () => {
    act(() => focus());
    outside().focus();
    act(() => {
      focus();
      focus();
    });
    expect(document.activeElement).toBe(notice());
  });

  it("returns the same function across renders", () => {
    act(() => root.render(<Screen />));
    act(() => focus());
    expect(new Set(seen).size).toBe(1);
  });
});
