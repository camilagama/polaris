// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnimatedFigure } from "./animated-figure";

const mounted: (() => void)[] = [];

function mount(text: string) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const show = (next: string, reading = false) =>
    act(() =>
      root.render(
        <AnimatedFigure reading={reading} text={next}>
          <span>{next}</span>
        </AnimatedFigure>
      )
    );
  show(text);
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return { container, show };
}

const entering = (container: HTMLElement) =>
  container.querySelector("[data-figure-changed]");

function endAnimation(element: Element | null | undefined) {
  if (!element) {
    throw new Error("Não há elemento para encerrar a animação.");
  }
  act(() => {
    element.dispatchEvent(new Event("animationend", { bubbles: true }));
  });
}

// no query matches, so the motion level is `full`: the one where the entrance plays
beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: false,
    media: query,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  vi.unstubAllGlobals();
});

describe("o fim da entrada do número", () => {
  it("só termina com a animação do próprio número: a de um elemento de dentro não conta", () => {
    const { container, show } = mount("R$ 10,00");
    show("R$ 20,00");

    endAnimation(entering(container)?.firstElementChild);
    expect(entering(container)).not.toBeNull();

    endAnimation(entering(container));
    expect(entering(container)).toBeNull();
    expect(container.textContent).toBe("R$ 20,00");
  });
});

describe("depois de ler o minigráfico", () => {
  it("parando no último dia, de mesmo valor do repouso, o próximo valor novo entra", () => {
    const { container, show } = mount("R$ 90,00");
    show("R$ 45,00", true);
    show("R$ 90,00", true);
    show("R$ 90,00");
    expect(entering(container)).toBeNull();

    show("R$ 120,00");

    expect(entering(container)?.textContent).toBe("R$ 120,00");
  });
});
