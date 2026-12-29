// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Progress } from "./progress";

const mounted: (() => void)[] = [];

function renderBar(bar: ReactNode): HTMLDivElement {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => {
    root.render(bar);
  });
  mounted.push(() => act(() => root.unmount()));
  return host;
}

function filledWidth(host: HTMLElement): string | undefined {
  return host.querySelector<HTMLElement>('[data-slot="progress-indicator"]')
    ?.style.width;
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

describe("o desenho da barra de progresso", () => {
  it.each([
    { max: 100, value: 53, width: "53%" },
    { max: 12, value: 3, width: "25%" },
    { max: 12, value: 12, width: "100%" },
    { max: 12, value: 0, width: "0%" },
  ])("enche $width da trilha com $value de $max", ({ max, value, width }) => {
    const host = renderBar(<Progress max={max} value={value} />);
    expect(filledWidth(host)).toBe(width);
  });

  it("desenha o traço de referência no começo da barra quando ele vale zero, fora do leitor de tela", () => {
    const host = renderBar(<Progress marker={0} value={40} />);
    const mark = host.querySelector<HTMLElement>(
      '[data-slot="progress-marker"]'
    );
    expect(mark?.style.left).toBe("0%");
    expect(mark?.getAttribute("aria-hidden")).toBe("true");
  });
});
