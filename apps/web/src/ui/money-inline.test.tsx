import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

const { MoneyText } = await import("./hidden-values");
const { Money } = await import("./money");

const MONO = /\bfont-mono\b/;
const SPAN_CLASSES = /<span[^>]*class="([^"]*)"/g;
const SPLIT_PARTS = /data-money-(?:currency|cents|number)=/;
const MASKED = /data-masked-money=""/;

const classesOf = (markup: string) =>
  [...markup.matchAll(SPAN_CLASSES)].map((match) => match[1] ?? "");

describe("o valor em frase (Money inline, MoneyText inline)", () => {
  beforeEach(() => {
    state.hidden = false;
  });

  it("sai em Geist com tabular-nums, sem font-mono e sem separar o R$", () => {
    const markup = renderToStaticMarkup(<Money inline text="R$ 1.620,00" />);
    expect(markup).toContain("R$ 1.620,00");
    expect(classesOf(markup).join(" ")).toContain("tabular-nums");
    expect(markup).not.toMatch(MONO);
    expect(markup).not.toMatch(SPLIT_PARTS);
  });

  it("ignora o tamanho e o split: o valor em frase é o da linha", () => {
    const markup = renderToStaticMarkup(
      <Money inline size="xl" split text="R$ 1.620,00" />
    );
    expect(markup).not.toMatch(MONO);
    expect(markup).not.toMatch(SPLIT_PARTS);
    expect(markup).not.toContain("text-value");
  });

  it("o peso é de quem chama", () => {
    const markup = renderToStaticMarkup(
      <MoneyText
        amountClassName="font-medium"
        inline
        text="atingido com R$ 1.620,00"
      />
    );
    expect(classesOf(markup).join(" ")).toContain("font-medium");
  });

  it("MoneyText inline: as palavras ficam como estão e cada valor sai em Geist", () => {
    const markup = renderToStaticMarkup(
      <MoneyText inline text="Alvo de R$ 1.500,00 atingido com R$ 1.620,00" />
    );
    expect(markup.startsWith("Alvo de <span")).toBe(true);
    expect(markup.match(/R\$ [\d.]+,\d{2}/g)).toEqual([
      "R$ 1.500,00",
      "R$ 1.620,00",
    ]);
    expect(markup).not.toMatch(MONO);
  });

  it("MoneyText sem inline segue em Geist Mono", () => {
    expect(renderToStaticMarkup(<MoneyText text="Custo R$ 62,40" />)).toMatch(
      MONO
    );
  });

  it("com os valores escondidos, o valor em frase é a máscara, na mesma face", () => {
    state.hidden = true;
    const markup = renderToStaticMarkup(
      <MoneyText inline text="de R$ 5.000,00" />
    );
    expect(markup).toMatch(MASKED);
    expect(markup).not.toContain("5.000,00");
    expect(markup).not.toMatch(MONO);
  });

  it("o destaque de bloco, com size md e split, mantém o R$ e os centavos menores em mono", () => {
    const markup = renderToStaticMarkup(
      <Money size="md" split text="R$ 3.630,50" />
    );
    expect(markup).toContain('data-money-currency=""');
    expect(markup).toContain('data-money-cents=""');
    expect(markup).toMatch(MONO);
  });
});
