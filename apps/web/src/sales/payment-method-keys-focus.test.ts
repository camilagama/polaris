import { afterEach, describe, expect, it, vi } from "vitest";
import { methodForKey } from "./payment-method-keys";

/**
 * Whether the number key picks a payment option while the focus is in a text field. The page is not loaded here, so
 * the element is a stand-in whose `closest` answers by hand.
 */
class FakeElement {
  readonly insideTextField: boolean;

  constructor(insideTextField: boolean) {
    this.insideTextField = insideTextField;
  }

  closest(): FakeElement | null {
    return this.insideTextField ? this : null;
  }
}

const METHODS = ["a", "b", "c"];
const KEY = {
  altKey: false,
  ctrlKey: false,
  key: "2",
  metaKey: false,
  shiftKey: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a number key with the focus on an element of the page", () => {
  it("picks nothing inside a text field and picks the option anywhere else", () => {
    vi.stubGlobal("Element", FakeElement);

    expect(
      methodForKey({ ...KEY, target: new FakeElement(true) }, METHODS)
    ).toBeNull();
    expect(
      methodForKey({ ...KEY, target: new FakeElement(false) }, METHODS)
    ).toBe("b");
  });
});
