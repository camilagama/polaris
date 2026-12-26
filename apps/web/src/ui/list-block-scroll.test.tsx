// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListBlock } from "./list-block";

/**
 * The panel of a list is a stop of the keyboard only when its content is wider than the box. happy-dom has no layout:
 * the widths are given here, and the observer of sizes calls back only for the element whose size the test changes, as
 * the one of a browser does.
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

/** The content gets another size (a longer name arrives) while the box keeps its own. */
function contentGrows(panel: HTMLElement, width: number) {
  contentWidth = width;
  act(() => {
    for (const callback of watched.get(panel.firstElementChild as Element) ??
      []) {
      callback();
    }
  });
}

function nameOf(element: HTMLElement) {
  const id = element.getAttribute("aria-labelledby");
  return id ? document.getElementById(id)?.textContent : null;
}

describe("ListBlock: o painel que rola de lado", () => {
  it.each([
    ["cabe com folga", 200],
    ["tem a largura da caixa", 300],
    ["passa só o 1 px do arredondamento", 301],
  ])("conteúdo que %s não é parada do teclado", (_case, content) => {
    const panel = mount({ box: 300, content });
    expect(panel.hasAttribute("tabindex")).toBe(false);
    expect(panel.hasAttribute("role")).toBe(false);
    expect(panel.hasAttribute("aria-labelledby")).toBe(false);
  });

  it("conteúdo mais largo entra na ordem do Tab, como um grupo com o nome da lista", () => {
    const panel = mount({ box: 300, content: 500 });
    expect(panel.getAttribute("tabindex")).toBe("0");
    expect(panel.getAttribute("role")).toBe("group");
    expect(nameOf(panel)).toBe("Produtos");
  });

  it("o conteúdo que alarga depois, sem a caixa mudar, passa a ser parada do teclado", () => {
    const panel = mount({ box: 300, content: 300 });
    expect(panel.hasAttribute("tabindex")).toBe(false);
    contentGrows(panel, 500);
    expect(panel.getAttribute("tabindex")).toBe("0");
  });
});
