// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import ArrowDownIcon from "lucide-react/dist/esm/icons/arrow-down";
import ArrowUpIcon from "lucide-react/dist/esm/icons/arrow-up";
import MinusIcon from "lucide-react/dist/esm/icons/minus";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { PaceLine, type PaceState } from "./pace-line";

afterEach(cleanup);

const DETAIL = "deveria estar em R$ 840,00 hoje";

function line(element: ReactElement) {
  const { container } = render(element);
  const paragraph = container.querySelector("p");
  if (!paragraph) {
    throw new Error("no pace line");
  }
  return paragraph;
}

/** The text left for a screen reader: everything out of `aria-hidden`. */
function spoken(element: Element) {
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) {
    hidden.remove();
  }
  return copy.textContent;
}

function drawingOf(Icon: typeof ArrowUpIcon) {
  const drawing = render(<Icon />).container.querySelector("svg")?.innerHTML;
  cleanup();
  if (!drawing) {
    throw new Error("no drawing");
  }
  return drawing;
}

describe("o ícone da linha do ritmo", () => {
  it.each<[PaceState, string, typeof ArrowUpIcon]>([
    ["ahead", "Adiantada", ArrowUpIcon],
    ["behind", "Atrasada", ArrowDownIcon],
    ["on_pace", "No ritmo", MinusIcon],
  ])("em %s (%s) desenha o sinal desse estado", (state, label, Icon) => {
    const expected = drawingOf(Icon);
    const icons = line(
      <PaceLine label={label} state={state} />
    ).querySelectorAll("svg");
    expect(icons).toHaveLength(1);
    expect(icons[0]?.innerHTML).toBe(expected);
  });

  it.each([
    ["na linha vazia", null],
    ["na frase sem estado", "Ainda não começou"],
  ])("não há ícone %s", (_name, label) => {
    expect(
      line(<PaceLine label={label} state={null} />).querySelector("svg")
    ).toBeNull();
  });
});

describe("o ponto entre a palavra e o detalhe", () => {
  it("separa os dois na tela e não é lido em voz alta", () => {
    const paragraph = line(
      <PaceLine detail={DETAIL} label="Atrasada" state="behind" />
    );
    expect(paragraph.textContent).toBe(`Atrasada · ${DETAIL}`);
    expect(spoken(paragraph)).toContain("Atrasada");
    expect(spoken(paragraph)).toContain(DETAIL);
    expect(spoken(paragraph)).not.toContain("·");
  });

  it.each<[string, string | null, PaceState | null]>([
    ["a palavra do ritmo", "Atrasada", "behind"],
    ["uma frase sem estado", "Ainda não começou", null],
    ["a linha vazia", null, null],
  ])("sem detalhe, %s fica sem ponto", (_name, label, state) => {
    expect(line(<PaceLine label={label} state={state} />).textContent).toBe(
      label ?? ""
    );
  });
});
