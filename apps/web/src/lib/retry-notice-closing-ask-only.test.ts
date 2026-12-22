import { describe, expect, it } from "vitest";
import { withoutRetryAsk } from "./retry-notice";

describe("withoutRetryAsk keeps a retry ask that is not the closing one", () => {
  it.each([
    "Não foi possível carregar. Tente novamente. Se continuar, fale com o suporte.",
    "A conexão caiu. Tente novamente. Depois confira o estoque.",
  ])("a sentence goes on after the ask: %s", (sentence) => {
    expect(withoutRetryAsk(sentence)).toBe(sentence);
  });

  it.each([
    "Não foi possível carregar. Tente novamente!",
    "Não foi possível carregar. Tente novamente?",
    "Não foi possível carregar. Tente novamente;",
  ])("only a full stop closes the ask: %s", (sentence) => {
    expect(withoutRetryAsk(sentence)).toBe(sentence);
  });
});
