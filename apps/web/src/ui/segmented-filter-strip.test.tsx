// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SegmentedFilter } from "@/ui/segmented-filter";

/**
 * The filter strip used with the keyboard, with options that change while it is on screen and in a box narrower than
 * its options. happy-dom has no layout, so the geometry is given: options of 90 px side by side in a box of 200 px.
 */
const OPTION = 90;
const BOX = 200;
/** What the fade at each edge covers. */
const FADE = 32;

type Options = ReadonlyArray<readonly [string, string]>;

const STATES: Options = [
  ["active", "Ativas"],
  ["archived", "Arquivadas"],
  ["deleted", "Removidas"],
];

const scrolled = new WeakMap<Element, number>();
const originals = new Map<string, PropertyDescriptor | undefined>();

const isBox = (element: Element) =>
  element.classList.contains("overflow-x-auto");
const tabsOf = (box: Element) => [
  ...box.querySelectorAll<HTMLElement>('[role="tab"]'),
];
const contentWidth = (box: Element) =>
  Math.max(BOX, tabsOf(box).length * OPTION);
const rect = (left: number, width: number) =>
  ({ left, right: left + width, width }) as DOMRect;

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

function giveLayout() {
  define("clientWidth", {
    get(this: HTMLElement) {
      return isBox(this) ? BOX : 0;
    },
  });
  define("scrollWidth", {
    get(this: HTMLElement) {
      return isBox(this) ? contentWidth(this) : 0;
    },
  });
  define("scrollLeft", {
    get(this: HTMLElement) {
      return scrolled.get(this) ?? 0;
    },
    set(this: HTMLElement, value: number) {
      const last = contentWidth(this) - BOX;
      scrolled.set(this, Math.min(Math.max(value, 0), last));
    },
  });
  define("getBoundingClientRect", {
    value(this: HTMLElement) {
      if (isBox(this)) {
        return rect(0, BOX);
      }
      const box = this.closest(".overflow-x-auto");
      if (!box) {
        return rect(0, 0);
      }
      const index = tabsOf(box).indexOf(this);
      return rect(index * OPTION - (scrolled.get(box) ?? 0), OPTION);
    },
    writable: true,
  });
}

let unmount: (() => void) | null = null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  unmount?.();
  unmount = null;
  document.body.replaceChildren();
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
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  unmount = () => act(() => root.unmount());
  return (content: React.ReactNode) => act(() => root.render(content));
}

const tab = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (element) => element.textContent === text
  ) as HTMLElement;
const selected = () =>
  document.querySelector<HTMLElement>(
    '[role="tab"][aria-selected="true"]'
  ) as HTMLElement;

function expectSelectedInSight() {
  const { left, right } = selected().getBoundingClientRect();
  expect(left).toBeGreaterThanOrEqual(FADE);
  expect(right).toBeLessThanOrEqual(BOX - FADE);
}

const strip = (
  value: string,
  options: Options,
  onSelect: (next: string) => void = () => undefined
) => (
  <SegmentedFilter
    label="Estado"
    onSelect={onSelect}
    options={options}
    value={value}
  />
);

function Kept({ onSelect }: { onSelect: (next: string) => void }) {
  const [value, setValue] = useState("active");
  return strip(value, STATES, (next) => {
    onSelect(next);
    setValue(next);
  });
}

describe("o filtro em faixa pelo teclado", () => {
  it("a seta vai para a opção vizinha e já a escolhe", async () => {
    const onSelect = vi.fn();
    mount()(<Kept onSelect={onSelect} />);
    act(() => tab("Ativas").focus());

    await act(async () => {
      tab("Ativas").dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "ArrowRight" })
      );
      await Promise.resolve();
    });

    await vi.waitFor(() =>
      expect(document.activeElement).toBe(tab("Arquivadas"))
    );
    expect(onSelect).toHaveBeenCalledWith("archived");
    expect(selected().textContent).toBe("Arquivadas");
  });
});

describe("o filtro em faixa quando as opções mudam", () => {
  it("uma opção que entra depois pode ser escolhida", () => {
    const onSelect = vi.fn();
    const render = mount();
    render(strip("active", STATES.slice(0, 2), onSelect));
    render(strip("active", STATES, onSelect));

    act(() => tab("Removidas").click());

    expect(onSelect).toHaveBeenCalledWith("deleted");
  });

  it("a opção com o foco continua com ele quando a contagem do texto muda", () => {
    const render = mount();
    render(strip("error", [["error", "Com erro (1)"]]));
    act(() => tab("Com erro (1)").focus());

    render(strip("error", [["error", "Com erro (2)"]]));

    expect(document.activeElement).toBe(tab("Com erro (2)"));
  });
});

describe("a opção escolhida de uma faixa que não cabe", () => {
  const FIVE: Options = [
    ["a", "A"],
    ["b", "B"],
    ["c", "C"],
    ["d", "D"],
    ["e", "E"],
  ];

  it("é trazida para a vista, fora do esmaecido das bordas", () => {
    giveLayout();

    mount()(strip("c", FIVE));

    expectSelectedInSight();
  });

  it("continua à vista quando entram opções antes dela", () => {
    giveLayout();
    const render = mount();
    render(strip("c", FIVE.slice(2)));

    render(strip("c", FIVE));

    expectSelectedInSight();
  });
});
