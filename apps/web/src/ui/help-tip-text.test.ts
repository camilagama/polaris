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
    expect(countSentences("R$ 1.234,56")).toBe(0);
    expect(
      helpTipTextProblem("Venda de R$ 1.234,56. Frete de R$ 1.050,00.")
    ).toBeNull();
  });

  it("só dispensa a abreviação 'vs.': outra palavra que termina em 'vs' fecha a frase", () => {
    expect(countSentences("Caixas de tvs. Confira o saldo.")).toBe(2);
  });

  it("não acha frase em texto sem pontuação final", () => {
    expect(countSentences("Nenhuma despesa recorrente")).toBe(0);
  });
});

describe("o tamanho do texto de ajuda", () => {
  it("não conta os espaços e as quebras de linha em volta", () => {
    const text = "a".repeat(HELP_TIP_MAX_CHARS);
    expect(helpTipTextProblem(`\n    ${text}\n  `)).toBeNull();
  });
});
