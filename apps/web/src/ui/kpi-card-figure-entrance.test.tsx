// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeroValue } from "./kpi-card";

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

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

// no query matches, so the motion level is `full`: the one where the entrance plays
beforeEach(() => {
  hiddenValues.hidden = false;
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: false,
    media: query,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

const entering = (container: HTMLElement) =>
  container.querySelector("[data-figure-changed]") !== null;

describe("a entrada do número do cartão", () => {
  it("um valor novo entra animado", () => {
    const { container, rerender } = mount(<HeroValue amount="10.00" />);
    expect(entering(container)).toBe(false);
    rerender(<HeroValue amount="20.00" />);
    expect(entering(container)).toBe(true);
  });

  it("o dia lido no minigráfico troca sem entrada, e a volta também", () => {
    const { container, rerender } = mount(<HeroValue amount="10.00" />);
    rerender(<HeroValue amount="20.00" reading />);
    expect(container.textContent).toContain("20,00");
    expect(entering(container)).toBe(false);
    rerender(<HeroValue amount="10.00" />);
    expect(entering(container)).toBe(false);
  });

  it("com os valores escondidos, um valor novo não pisca a máscara", () => {
    hiddenValues.hidden = true;
    const { container, rerender } = mount(<HeroValue amount="10.00" />);
    rerender(<HeroValue amount="20.00" />);
    expect(container.textContent).toContain("valor escondido");
    expect(entering(container)).toBe(false);
  });
});
