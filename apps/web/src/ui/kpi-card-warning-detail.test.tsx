// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeroValue, KpiTile } from "./kpi-card";

const DETAIL = "5 de 23 dias sem custo";

/** The widths the browser would measure: the room the line leaves and the whole text. */
const widths = { room: 0, text: 0 };
const observers = new Set<FakeResizeObserver>();

class FakeResizeObserver {
  readonly targets = new Set<Element>();
  readonly callback: () => void;
  constructor(callback: () => void) {
    this.callback = callback;
    observers.add(this);
  }
  observe(target: Element) {
    this.targets.add(target);
  }
  disconnect() {
    observers.delete(this);
  }
}

/** Only who watches this box hears that it changed size, as in the browser. */
const resized = (target: Element) =>
  act(() => {
    for (const observer of observers) {
      if (observer.targets.has(target)) {
        observer.callback();
      }
    }
  });

const mounted: (() => void)[] = [];

function mount(element: ReactElement) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(element));
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return {
    container,
    rerender: (next: ReactElement) => act(() => root.render(next)),
  };
}

function unmountAll() {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
}

beforeEach(() => {
  observers.clear();
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function measured(this: HTMLElement) {
      let width = 0;
      if (this.hasAttribute("data-kpi-warning-detail")) {
        width = widths.room;
      } else if (this.parentElement?.hasAttribute("data-kpi-warning-detail")) {
        width = widths.text;
      }
      return { width } as DOMRect;
    }
  );
});

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function draw(room: number, text: number) {
  widths.room = room;
  widths.text = text;
  const { container } = mount(
    <KpiTile
      entity="result"
      id="kpi"
      title="Resultado"
      value={<HeroValue amount="129.90" />}
      warning="Incompleta"
      warningDetail={DETAIL}
    />
  );
  const box = container.querySelector("[data-kpi-warning-detail]");
  const words = box?.firstElementChild;
  if (!(box && words)) {
    throw new Error("sem o detalhe do aviso");
  }
  return { box, words };
}

/** Out of sight and out of what a screen reader says, or neither. */
const seen = (box: Element) => ({
  drawn: !box.classList.contains("invisible"),
  read: box.getAttribute("aria-hidden") !== "true",
});
const SHOWN = { drawn: true, read: true };
const HIDDEN = { drawn: false, read: false };

describe("o detalhe do aviso no cartão", () => {
  it("aparece inteiro quando cabe, mesmo justo", () => {
    expect(seen(draw(200, 120).box)).toEqual(SHOWN);
    unmountAll();
    expect(seen(draw(120, 120).box)).toEqual(SHOWN);
  });

  it("some inteiro quando não cabe, sem ficar cortado", () => {
    expect(seen(draw(100, 120).box)).toEqual(HIDDEN);
  });

  it("some quando o cartão estreita e volta quando alarga", () => {
    const { box } = draw(200, 120);
    widths.room = 100;
    resized(box);
    expect(seen(box)).toEqual(HIDDEN);
    widths.room = 200;
    resized(box);
    expect(seen(box)).toEqual(SHOWN);
  });

  it("some quando só o texto cresce, com o cartão do mesmo tamanho", () => {
    const { box, words } = draw(200, 120);
    widths.text = 240;
    resized(words);
    expect(seen(box)).toEqual(HIDDEN);
  });
});
