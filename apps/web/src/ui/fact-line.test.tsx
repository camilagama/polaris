import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FactLine } from "./fact-line";

const DOT = "·";
const dots = (html: string) => html.split(DOT).length - 1;

describe("FactLine", () => {
  it("shows no dot with a single fact", () => {
    const html = renderToStaticMarkup(
      <FactLine facts={[{ key: "a", content: "Todo mês" }]} />
    );
    expect(dots(html)).toBe(0);
    expect(html).toContain("Todo mês");
  });

  it("shows one dot less than the facts, each in the padding of the fact it precedes", () => {
    const html = renderToStaticMarkup(
      <FactLine
        facts={[
          { key: "a", content: "Todo mês" },
          { key: "b", content: "Aluguel" },
          { key: "c", content: "Próxima: 5 de janeiro" },
        ]}
      />
    );
    expect(dots(html)).toBe(2);
    expect(html).toBe(
      '<span class="-ml-3 flex flex-wrap"><span class="relative pl-3">Todo mês</span> ' +
        '<span class="relative pl-3"><span class="absolute left-0 w-3 text-center">·</span> Aluguel</span> ' +
        '<span class="relative pl-3"><span class="absolute left-0 w-3 text-center">·</span> Próxima: 5 de janeiro</span></span>'
    );
  });

  it("stacks the facts below 640 px and hides the dot there", () => {
    const html = renderToStaticMarkup(
      <FactLine
        facts={[
          { key: "a", content: "Registrado em ontem" },
          { key: "b", content: "Visto por último agora" },
        ]}
        stackBelowSm
      />
    );
    expect(html).toBe(
      '<span class="flex flex-col sm:-ml-3 sm:flex-row sm:flex-wrap"><span class="sm:pl-3">Registrado em ontem</span> ' +
        '<span class="relative sm:pl-3"><span class="absolute left-0 w-3 text-center max-sm:hidden">·</span> Visto por último agora</span></span>'
    );
  });
});
