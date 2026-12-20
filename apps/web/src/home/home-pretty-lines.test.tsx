import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GoalBlock } from "./home-goal";
import { BlockError } from "./home-parts";

const SENTENCE = "Defina quanto quer vender no mês e acompanhe aqui.";
const ERROR_TEXT = "Não deu para carregar os números da loja.";

const noop = () => undefined;

const classesOf = (html: string, tag: string, content: string) => {
  const found = new RegExp(
    `<${tag} [^>]*class="([^"]*)"[^>]*>${content}<`
  ).exec(html);
  return found?.[1]?.split(" ") ?? [];
};

describe("palavra sozinha na última linha, no estado sem meta e no aviso de erro", () => {
  it("o parágrafo do estado sem meta traz text-pretty", () => {
    const html = renderToStaticMarkup(
      <GoalBlock
        block={{ data: [], status: "ready" }}
        onRetry={noop}
        projection={null}
        today="2026-11-11"
        view={{ kind: "none" }}
      />
    );
    expect(html).toContain(SENTENCE);
    expect(classesOf(html, "p", SENTENCE)).toContain("text-pretty");
  });

  it("o título do aviso de erro do bloco traz text-pretty, com e sem botão", () => {
    for (const onRetry of [noop, null]) {
      const html = renderToStaticMarkup(
        <BlockError message={ERROR_TEXT} onRetry={onRetry} />
      );
      expect(html).toContain(ERROR_TEXT);
      expect(classesOf(html, "div", ERROR_TEXT)).toContain("text-pretty");
    }
  });
});
