// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListBlock } from "./list-block";

/**
 * happy-dom has no layout: the widths are given here, and the observer of sizes calls back only for the element
 * whose size the test changes, as the one of a browser does. Only the box changes size in this file.
 */
let boxWidth = 0;
let contentWidth = 0;
const watched = new Map<Element, Set<() => void>>();

class SizeObserver {
  readonly #callback: () => void;
  constructor(callback: () => void) {
    this.#callback = callback;
  }
  observe(element: Element) {
    const callbacks = watched.get(element) ?? new Set();
    watched.set(element, callbacks.add(this.#callback));
  }
  disconnect() {
    for (const callbacks of watched.values()) {
      callbacks.delete(this.#callback);
    }
  }
}

let unmount: (() => void) | null = null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", SizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => boxWidth
  );
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(
    () => contentWidth
  );
});

afterEach(() => {
  unmount?.();
  unmount = null;
  watched.clear();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(widths: { box: number; content: number }) {
  boxWidth = widths.box;
  contentWidth = widths.content;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <ListBlock state="rows" title="Produtos">
        <ListBlock.Row>Camiseta</ListBlock.Row>
      </ListBlock>
    )
  );
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  const panel = host.querySelector<HTMLElement>("[data-list-block-scroll]");
  if (!panel) {
    throw new Error("o painel não foi desenhado");
  }
  return panel;
}

/** The box gets another width (the window narrows) while the content keeps its own. */
function boxResizes(panel: HTMLElement, width: number) {
  boxWidth = width;
  act(() => {
    for (const callback of watched.get(panel) ?? []) {
      callback();
    }
  });
}

describe("ListBlock: a caixa que muda de largura sozinha", () => {
  it("a caixa que estreita, com o mesmo conteúdo, passa a ser parada do teclado", () => {
    const panel = mount({ box: 500, content: 400 });
    expect(panel.hasAttribute("tabindex")).toBe(false);

    boxResizes(panel, 300);

    expect(panel.getAttribute("tabindex")).toBe("0");
    expect(panel.getAttribute("role")).toBe("group");
  });
});
