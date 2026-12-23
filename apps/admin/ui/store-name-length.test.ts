import { describe, expect, it } from "vitest";
import { createDom, storeName } from "./dom";
import { byTag, FakeDocument, type FakeElement } from "./test-dom";

function shownOnScreen(name: string): string | undefined {
  const dom = createDom(new FakeDocument() as unknown as Document);
  const element = storeName(dom, name, "id") as unknown as FakeElement;
  return byTag(element, "bdi")[0]?.textContent;
}

describe("the length of a store name on the screen", () => {
  it("shows a name of 80 characters whole", () => {
    const name = `${"a".repeat(79)}b`;

    expect(shownOnScreen(name)).toBe(name);
  });

  it("cuts a name of 81 characters after the 80th", () => {
    const first80 = `${"a".repeat(79)}b`;

    expect(shownOnScreen(`${first80}c`)).toBe(`${first80}…`);
  });
});
