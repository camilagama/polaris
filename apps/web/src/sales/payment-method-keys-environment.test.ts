// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { methodForKey, useMethodKeysEnabled } from "./payment-method-keys";

const TOUCH_VARIANT = /@custom-variant touch \{\s*@media ([^{]+)\{/;
const methods = ["a", "b", "c"] as const;

function keyOn(target: unknown, key = "2") {
  return {
    altKey: false,
    ctrlKey: false,
    key,
    metaKey: false,
    shiftKey: false,
    target,
  };
}

function element(html: string): Element {
  const host = document.createElement("div");
  host.innerHTML = html;
  const found = host.firstElementChild;
  if (!found) {
    throw new Error("the fixture has no element");
  }
  return found;
}

describe("the digit keys while the focus is on a control", () => {
  it.each([
    ["a text field", '<input type="text">'],
    ["a field without a type", "<input>"],
    ["a search field", '<input type="search">'],
    ["a text area", "<textarea></textarea>"],
    ["a menu of options", "<select><option>1</option></select>"],
    ["an editable block", '<div contenteditable="true"></div>'],
    ["an editable block with no value", "<div contenteditable></div>"],
    [
      "an element inside an editable block",
      '<div contenteditable="true"><b>x</b></div>',
    ],
  ])("leave the digit to %s", (_, html) => {
    const target = html.includes("<b>")
      ? element(html).querySelector("b")
      : element(html);
    expect(methodForKey(keyOn(target), methods)).toBeNull();
  });

  it.each([
    ["a radio button", '<input type="radio">'],
    ["a checkbox", '<input type="checkbox">'],
    ["a button", "<button>Pix</button>"],
    ["a block that is not editable", '<div contenteditable="false"></div>'],
  ])("still pick the option with the focus on %s", (_, html) => {
    expect(methodForKey(keyOn(element(html)), methods)).toBe("b");
  });
});

describe("the touch query and its listener", () => {
  const listeners = new Set<() => void>();
  let matches = false;
  const matchMedia = vi.fn((query: string) => ({
    addEventListener: (type: string, listener: () => void) => {
      if (type === "change") {
        listeners.add(listener);
      }
    },
    matches,
    media: query,
    removeEventListener: (type: string, listener: () => void) => {
      if (type === "change") {
        listeners.delete(listener);
      }
    },
  }));

  beforeEach(() => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    listeners.clear();
    matches = false;
    matchMedia.mockClear();
    vi.stubGlobal("matchMedia", matchMedia);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("asks the same question as the touch variant of the theme", () => {
    const theme = readFileSync(
      join(import.meta.dirname, "../../../../packages/ui/src/theme.css"),
      "utf8"
    );
    const variant = TOUCH_VARIANT.exec(theme);
    expect(variant).not.toBeNull();
    renderHook(() => useMethodKeysEnabled());
    expect(matchMedia).toHaveBeenCalledWith(variant?.[1]?.trim());
  });

  it("follows the pointer and the width as they change, and stops listening on unmount", () => {
    const { result, unmount } = renderHook(() => useMethodKeysEnabled());
    expect(result.current).toBe(true);
    expect(listeners.size).toBe(1);

    matches = true;
    act(() => {
      for (const listener of listeners) {
        listener();
      }
    });
    expect(result.current).toBe(false);

    unmount();
    expect(listeners.size).toBe(0);
  });
});
