// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIRST_STEPS_ANCHOR } from "../app-shell/first-steps";
import { ChecklistBlock } from "./home-figures";

const CHECKLIST = { firstProductId: null, hasStock: false } as const;

const scrolled: Array<{ id: string; options: unknown }> = [];

beforeEach(() => {
  scrolled.length = 0;
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (
    this: Element,
    options
  ) {
    scrolled.push({ id: this.id, options });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
});

describe("o link dos primeiros passos no pé do menu", () => {
  it("chegando por ele, o bloco vai para o meio da tela", () => {
    window.location.hash = `#${FIRST_STEPS_ANCHOR}`;
    render(<ChecklistBlock checklist={CHECKLIST} />);
    expect(scrolled).toEqual([
      { id: FIRST_STEPS_ANCHOR, options: { block: "center" } },
    ]);
  });

  it("abrindo o Início sem ele, a tela não é rolada", () => {
    render(<ChecklistBlock checklist={CHECKLIST} />);
    expect(scrolled).toEqual([]);
  });
});
