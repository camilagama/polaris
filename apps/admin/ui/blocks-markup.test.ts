import { describe, expect, it } from "vitest";
import { facts, table } from "./blocks";
import { createDom } from "./dom";
import { byTag, FakeDocument, type FakeElement } from "./test-dom";

const dom = () => createDom(new FakeDocument() as unknown as Document);

const built = () =>
  table(
    dom(),
    "Lojas",
    ["Nome", "Plano"],
    [["Loja da Ana", "Free"]]
  ) as unknown as FakeElement;

describe("a table", () => {
  it("has a caption for screen readers only", () => {
    const [caption] = byTag(built(), "caption");

    expect(caption?.textContent).toBe("Lojas");
    expect(caption?.getAttribute("class")).toBe("sr-only");
  });

  it("says each header names its column", () => {
    const scopes = byTag(built(), "th").map((th) => th.getAttribute("scope"));

    expect(scopes).toEqual(["col", "col"]);
  });
});

describe("label and value pairs", () => {
  it("is the list the sheet lays out as facts", () => {
    const list = facts(dom(), [["Plano", "Free"]]) as unknown as FakeElement;

    expect(list.getAttribute("class")).toBe("facts");
  });
});
