import type { MouseEvent } from "react";
import { describe, expect, it } from "vitest";
import { isPlainClick } from "@/lib/plain-click";

function click(overrides: Partial<MouseEvent<HTMLAnchorElement>> = {}) {
  return {
    altKey: false,
    button: 0,
    ctrlKey: false,
    defaultPrevented: false,
    metaKey: false,
    shiftKey: false,
    ...overrides,
  } as MouseEvent<HTMLAnchorElement>;
}

describe("isPlainClick", () => {
  it("is true for a simple click of the main button", () => {
    expect(isPlainClick(click())).toBe(true);
  });

  it("is false when something already prevented the default", () => {
    expect(isPlainClick(click({ defaultPrevented: true }))).toBe(false);
  });

  it.each([1, 2])(
    "is false for button %i, which is not the main one",
    (button) => {
      expect(isPlainClick(click({ button }))).toBe(false);
    }
  );

  it.each(["metaKey", "ctrlKey", "shiftKey", "altKey"] as const)(
    "is false with %s held",
    (key) => {
      expect(isPlainClick(click({ [key]: true }))).toBe(false);
    }
  );

  it("is false with several keys held", () => {
    expect(isPlainClick(click({ ctrlKey: true, shiftKey: true }))).toBe(false);
  });
});
