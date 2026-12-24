import { describe, expect, it } from "vitest";
import { createDom } from "./dom";
import { FakeDocument } from "./test-dom";
import { textCount } from "./text-count";

describe("the counter of a short text", () => {
  it("starts at zero, for the forms that show it before anything is typed", () => {
    const dom = createDom(new FakeDocument() as unknown as Document);

    const { counter } = textCount(dom, "motivo", "Motivo", 500);

    expect(counter.textContent).toBe("0 de 500 caracteres");
  });
});
