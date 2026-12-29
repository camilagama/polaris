import ArrowDownIcon from "lucide-react/dist/esm/icons/arrow-down";
import ArrowUpIcon from "lucide-react/dist/esm/icons/arrow-up";
import MinusIcon from "lucide-react/dist/esm/icons/minus";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PaceLine, type PaceState } from "./pace-line";

const DETAIL = "deveria estar em R$ 840,00 hoje";

const DRAWING = /<svg[^>]*>(.*?)<\/svg>/g;
const OUT_OF_READING = /<(\w+)[^>]*aria-hidden="true"[^>]*>.*?<\/\1>/g;
const TAG = /<[^>]+>/g;

const drawings = (element: ReactElement) =>
  [...renderToStaticMarkup(element).matchAll(DRAWING)].map((match) => match[1]);

const written = (element: ReactElement) =>
  renderToStaticMarkup(element).replace(TAG, "");

/** The text left for a screen reader: everything out of `aria-hidden`. */
const spoken = (element: ReactElement) =>
  renderToStaticMarkup(element).replace(OUT_OF_READING, "").replace(TAG, "");

describe("o ícone da linha do ritmo", () => {
  it.each<[PaceState, string, typeof ArrowUpIcon]>([
    ["ahead", "Adiantada", ArrowUpIcon],
    ["behind", "Atrasada", ArrowDownIcon],
    ["on_pace", "No ritmo", MinusIcon],
  ])("em %s (%s) desenha o sinal desse estado", (state, label, Icon) => {
    const expected = drawings(<Icon />);
    expect(expected).toHaveLength(1);
    expect(drawings(<PaceLine label={label} state={state} />)).toEqual(
      expected
    );
  });

  it.each([
    ["na linha vazia", null],
    ["na frase sem estado", "Ainda não começou"],
  ])("não há ícone %s", (_name, label) => {
    expect(drawings(<PaceLine label={label} state={null} />)).toEqual([]);
  });
});

describe("o ponto entre a palavra e o detalhe", () => {
  it("separa os dois na tela e não é lido em voz alta", () => {
    const line = <PaceLine detail={DETAIL} label="Atrasada" state="behind" />;
    expect(written(line)).toBe(`Atrasada · ${DETAIL}`);
    expect(spoken(line)).toContain("Atrasada");
    expect(spoken(line)).toContain(DETAIL);
    expect(spoken(line)).not.toContain("·");
  });

  it.each<[string, string | null, PaceState | null]>([
    ["a palavra do ritmo", "Atrasada", "behind"],
    ["uma frase sem estado", "Ainda não começou", null],
    ["a linha vazia", null, null],
  ])("sem detalhe, %s fica sem ponto", (_name, label, state) => {
    const line = <PaceLine label={label} state={state} />;
    expect(renderToStaticMarkup(line)).toContain("<p");
    expect(written(line)).toBe(label ?? "");
  });
});
