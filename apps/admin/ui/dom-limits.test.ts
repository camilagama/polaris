import { describe, expect, it } from "vitest";
import {
  checkAttribute,
  createDom,
  hasControlCharacter,
  labelName,
  NAME_LIMIT,
  revealedText,
  storeName,
} from "./dom";
import { byTag, FakeDocument, type FakeElement } from "./test-dom";

describe("an attribute that only contains an aria name", () => {
  it.each(["data-aria-label", "onaria-label", "aria-label:x"])(
    "refuses %s",
    (name) => {
      expect(() => checkAttribute(name, "x")).toThrow();
    }
  );
});

describe("the ends of the control characters above ASCII", () => {
  it.each(["\u007f", "\u009f"])("sees %j", (character) => {
    expect(hasControlCharacter(`Loja${character}`)).toBe(true);
    expect(labelName(`Loja${character}Ana`)).toBe("Loja\uFFFDAna");
  });
});

describe("line and paragraph separators", () => {
  it.each(["\u2028", "\u2029"])("shows %j as a character", (character) => {
    expect(labelName(`Loja${character}Ana`)).toBe("Loja\uFFFDAna");
    expect(revealedText(`Loja${character}Ana`)).toBe("Loja\uFFFDAna");
  });
});

describe("how much of a text is shown", () => {
  it("keeps a name of exactly the limit whole", () => {
    const name = "a".repeat(NAME_LIMIT);
    expect(labelName(name)).toBe(name);
  });

  it("keeps a customer's notes of 2000 characters whole when revealed", () => {
    const notes = "a".repeat(2000);
    expect(revealedText(notes)).toBe(notes);
  });

  it("keeps a long store name whole in the tooltip", () => {
    const dom = createDom(new FakeDocument() as unknown as Document);
    const name = "a".repeat(200);

    const shown = storeName(dom, name, "id") as unknown as FakeElement;

    expect(byTag(shown, "bdi")[0]?.getAttribute("title")).toBe(name);
  });
});
