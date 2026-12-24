// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import {
  FORM_BODY_CLASS,
  FORM_HEADER_CLASS,
  FORM_POPUP_CLASS,
  followVisualViewport,
} from "./dialog-layout";

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
  document.body.replaceChildren();
});

function openWithFocusOn(tag: string, attributes: Record<string, string> = {}) {
  const popup = document.createElement("div");
  const control = document.createElement(tag);
  for (const [name, value] of Object.entries({
    tabindex: "0",
    ...attributes,
  })) {
    control.setAttribute(name, value);
  }
  popup.append(control);
  document.body.append(popup);
  const cleanup = followVisualViewport(popup);
  if (cleanup) {
    cleanups.push(cleanup);
  }
  control.focus();
  expect(document.activeElement).toBe(control);
  popup.scrollTop = 29;
  popup.dispatchEvent(new Event("scroll"));
  return popup;
}

describe("a dialog that scrolls as a whole, as it opens", () => {
  it.each([
    ["input", "input", {}],
    ["textarea", "textarea", {}],
    ["select", "select", {}],
    ["editable text", "div", { contenteditable: "true" }],
  ])("keeps the scroll that shows a focused %s", (_name, tag, attributes) => {
    expect(openWithFocusOn(tag, attributes).scrollTop).toBe(29);
  });

  it("goes back to the top when the focus is on a button", () => {
    expect(openWithFocusOn("button").scrollTop).toBe(0);
  });
});

describe("the classes of the form dialog that a person sees", () => {
  it("keeps the stacking and surface classes of the popup", () => {
    const popup = FORM_POPUP_CLASS.split(" ");
    expect(popup).toContain("z-50");
    expect(popup).toContain("bg-popover");
  });

  it("keeps the divider of the header and the vertical padding of the body", () => {
    expect(FORM_HEADER_CLASS.split(" ")).toContain("border-b");
    expect(FORM_BODY_CLASS.split(" ")).toContain("py-4");
  });
});
