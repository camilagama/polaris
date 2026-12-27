// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SectionTabs } from "@/ui/section-tabs";

/**
 * A list of tabs that does not fit, with the geometry happy-dom does not have: tabs of 90 px side by side in a box of
 * 200 px that scrolls inside its limits, as in a browser. The open tab has to stay 32 px away from the edges, where the
 * fade is drawn.
 */
const TAB = 90;
const ROOM = 32;
const box = { width: 200 };
const scrolled = new WeakMap<Element, number>();
const originals = new Map<string, PropertyDescriptor | undefined>();
let resized: Array<{ callback: () => void; target: Element }> = [];

const isList = (element: Element) =>
  element.classList.contains("overflow-x-auto");
const tabsOf = (list: Element) => [
  ...list.querySelectorAll<HTMLElement>('[role="tab"]'),
];
const contentWidth = (list: Element) =>
  Math.max(box.width, tabsOf(list).length * TAB);

function rect(left: number, width: number) {
  return { left, right: left + width, width } as DOMRect;
}

function define(name: string, descriptor: PropertyDescriptor) {
  originals.set(
    name,
    Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)
  );
  Object.defineProperty(HTMLElement.prototype, name, {
    configurable: true,
    ...descriptor,
  });
}

beforeEach(() => {
  box.width = 200;
  resized = [];
  define("clientWidth", {
    get(this: HTMLElement) {
      return isList(this) ? box.width : 0;
    },
  });
  define("scrollWidth", {
    get(this: HTMLElement) {
      return isList(this) ? contentWidth(this) : 0;
    },
  });
  define("scrollLeft", {
    get(this: HTMLElement) {
      return scrolled.get(this) ?? 0;
    },
    set(this: HTMLElement, value: number) {
      const last = contentWidth(this) - box.width;
      scrolled.set(this, Math.min(Math.max(value, 0), last));
    },
  });
  define("getBoundingClientRect", {
    value(this: HTMLElement) {
      if (isList(this)) {
        return rect(0, box.width);
      }
      const list = this.closest(".overflow-x-auto");
      if (!list) {
        return rect(0, 0);
      }
      const index = tabsOf(list).indexOf(this);
      return rect(index * TAB - (scrolled.get(list) ?? 0), TAB);
    },
    writable: true,
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe(target: Element) {
        resized.push({ callback: this.callback, target });
      }
      unobserve(target: Element) {
        resized = resized.filter((entry) => entry.target !== target);
      }
      disconnect() {
        resized = resized.filter((entry) => entry.callback !== this.callback);
      }
    }
  );
});

let unmount: (() => void) | null = null;

afterEach(() => {
  unmount?.();
  unmount = null;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  for (const [name, descriptor] of originals) {
    if (descriptor) {
      Object.defineProperty(HTMLElement.prototype, name, descriptor);
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, name);
    }
  }
  originals.clear();
});

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  return (node: ReactNode) => act(() => root.render(node));
}

const tabs = (...values: string[]) =>
  values.map((value) => ({ label: value.toUpperCase(), value }));
const FIVE = tabs("a", "b", "c", "d", "e");

const strip = (value: string, shown = FIVE, surface?: "page" | "popover") => (
  <SectionTabs
    label="Partes"
    tabs={shown}
    value={value}
    {...(surface ? { surface } : {})}
  />
);

const scrollBox = () =>
  document.querySelector(".overflow-x-auto") as HTMLDivElement;
const fades = () =>
  [...document.querySelectorAll("[data-tabs-edge]")].map((edge) =>
    edge.getAttribute("data-tabs-edge")
  );
const openTab = () =>
  (
    document.querySelector('[role="tab"][aria-selected="true"]') as HTMLElement
  ).getBoundingClientRect();

function expectClearOfTheFades() {
  expect(openTab().left).toBeGreaterThanOrEqual(ROOM);
  expect(openTab().right).toBeLessThanOrEqual(box.width - ROOM);
}

describe("o esmaecido diz para que lado há mais abas", () => {
  it("no começo da lista, só à direita", () => {
    mount()(strip("a"));
    expect(fades()).toEqual(["end"]);
  });

  it("com todas as abas cabendo, em nenhum lado", () => {
    mount()(strip("a", tabs("a", "b")));
    expect(fades()).toEqual([]);
  });

  it("no fim da lista, só à esquerda", () => {
    mount()(strip("e"));
    expect(fades()).toEqual(["start"]);
  });

  it("acompanha a rolagem feita com o dedo", () => {
    mount()(strip("a"));
    act(() => {
      scrollBox().scrollLeft = 100;
      scrollBox().dispatchEvent(new Event("scroll"));
    });
    expect(fades()).toEqual(["start", "end"]);
  });

  it("some quando a tela gira e a lista passa a caber", () => {
    mount()(strip("a"));
    box.width = 600;
    act(() => {
      for (const { callback, target } of resized) {
        if (target === scrollBox()) {
          callback();
        }
      }
    });
    expect(fades()).toEqual([]);
  });

  it("num diálogo, o esmaecido tem a cor do diálogo", () => {
    mount()(strip("a", FIVE, "popover"));
    const edge = document.querySelector('[data-tabs-edge="end"]');
    expect(edge?.classList.contains("from-popover")).toBe(true);
  });
});

describe("a aba aberta fica à vista, fora do esmaecido", () => {
  it("a última, lá adiante na lista", () => {
    mount()(strip("e"));
    expect(openTab().right).toBeLessThanOrEqual(box.width);
    expect(openTab().left).toBeGreaterThanOrEqual(ROOM);
  });

  it("uma que caberia na caixa mas ficaria sob o esmaecido da direita", () => {
    mount()(strip("b"));
    expectClearOfTheFades();
  });

  it("ao trocar para uma aba que ficou sob o esmaecido da esquerda", () => {
    const render = mount();
    render(strip("e"));
    render(strip("d"));
    expectClearOfTheFades();
  });

  it("quando uma aba nova entra antes da aberta", () => {
    const render = mount();
    render(strip("c", tabs("a", "c", "d", "e")));
    expectClearOfTheFades();
    render(strip("c", tabs("a", "b", "c", "d", "e")));
    expectClearOfTheFades();
  });
});
