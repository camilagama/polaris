// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HideValuesButton, MoneyText } from "./hidden-values";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

function render(content: ReactNode) {
  act(() => root.render(content));
}

const toggle = () =>
  container.querySelector<HTMLButtonElement>(
    'button[aria-label="Esconder valores"]'
  );

function press() {
  act(() => toggle()?.click());
}

function seen() {
  const eye = toggle()?.querySelector("svg")?.classList;
  return {
    crossedEye: eye?.contains("lucide-eye-off"),
    openEye: eye?.contains("lucide-eye"),
    pressed: toggle()?.getAttribute("aria-pressed"),
  };
}

const SHOWN = { crossedEye: false, openEye: true, pressed: "false" };
const HIDDEN = { crossedEye: true, openEye: false, pressed: "true" };

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  // the choice lives in the module for the whole file: clearing the storage does not show the values again
  if (toggle()?.getAttribute("aria-pressed") === "true") {
    press();
  }
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
});

describe("o botão Esconder valores", () => {
  it("troca o olho e o estado pressionado no toque, e volta no segundo", () => {
    render(<HideValuesButton />);
    expect(seen()).toEqual(SHOWN);

    press();
    expect(seen()).toEqual(HIDDEN);

    press();
    expect(seen()).toEqual(SHOWN);
  });
});

describe("MoneyText com o mesmo valor duas vezes na frase", () => {
  it("não deixa o valor antigo na frase quando um deles muda", () => {
    render(<MoneyText text="Alvo de R$ 1.500,00, feito R$ 1.500,00" />);

    render(<MoneyText text="Alvo de R$ 2.000,00, feito R$ 1.500,00" />);
    expect(container.textContent).toBe(
      "Alvo de R$ 2.000,00, feito R$ 1.500,00"
    );

    render(<MoneyText text="Alvo de R$ 2.000,00" />);
    expect(container.textContent).toBe("Alvo de R$ 2.000,00");
  });
});
