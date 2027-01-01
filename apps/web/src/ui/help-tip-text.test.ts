import { describe, expect, it } from "vitest";
import {
  countSentences,
  HELP_TIP_MAX_CHARS,
  helpTipTextProblem,
} from "./help-tip-text";

describe("o que conta como frase no texto de ajuda", () => {
  it("conta a reticência de um caractere só como fim de frase", () => {
    expect(helpTipTextProblem("Uma… Duas… Três…")).toBe(
      "3 sentences, the limit is 2"
    );
  });

  it("não conta o ponto de milhar de um valor como fim de frase", () => {
    expect(
      helpTipTextProblem("Venda de R$ 1.234,56. Frete de R$ 1.050,00.")
    ).toBeNull();
  });

  it("só dispensa a abreviação 'vs.': outra palavra que termina em 'vs' fecha a frase", () => {
    expect(countSentences("Caixas de tvs. Confira o saldo.")).toBe(2);
  });

  it("conta a última frase sem ponto final", () => {
    expect(helpTipTextProblem("Uma. Duas. Três")).toBe(
      "3 sentences, the limit is 2"
    );
  });

  it("aceita uma ou duas frases quando a última não tem ponto", () => {
    expect(helpTipTextProblem("Uma. Duas")).toBeNull();
    expect(helpTipTextProblem("Uma")).toBeNull();
  });

  it("não conta como frase o espaço que sobra depois do último ponto", () => {
    expect(countSentences("Uma. Duas.\n  ")).toBe(2);
  });
});

describe("o tamanho do texto de ajuda", () => {
  it("não conta os espaços e as quebras de linha em volta", () => {
    const text = "a".repeat(HELP_TIP_MAX_CHARS);
    expect(helpTipTextProblem(`\n    ${text}\n  `)).toBeNull();
  });
});
