// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeroValue } from "./kpi-card";

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

// a mouse screen with motion allowed: the only place where the entrance plays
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
  cleanup();
  vi.unstubAllGlobals();
});

const entering = (container: HTMLElement) =>
  container.querySelector("[data-figure-changed]") !== null;

describe("a entrada do número do cartão", () => {
  it("um valor novo entra animado", () => {
    const { container, rerender } = render(<HeroValue amount="10.00" />);
    expect(entering(container)).toBe(false);
    rerender(<HeroValue amount="20.00" />);
    expect(entering(container)).toBe(true);
  });

  it("o dia lido no minigráfico troca sem entrada, e a volta também", () => {
    const { container, rerender } = render(<HeroValue amount="10.00" />);
    rerender(<HeroValue amount="20.00" reading />);
    expect(container.textContent).toContain("20,00");
    expect(entering(container)).toBe(false);
    rerender(<HeroValue amount="10.00" />);
    expect(entering(container)).toBe(false);
  });

  it("com os valores escondidos, um valor novo não pisca a máscara", () => {
    hiddenValues.hidden = true;
    const { container, rerender } = render(<HeroValue amount="10.00" />);
    rerender(<HeroValue amount="20.00" />);
    expect(container.textContent).toContain("valor escondido");
    expect(entering(container)).toBe(false);
  });
});
