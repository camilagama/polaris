import { describe, expect, it, vi } from "vitest";
import { EMPTY_TITLE_MAX } from "@/ui/empty-state";
import { countSentences } from "@/ui/help-tip-text";
import { emptyRulesText } from "./expense-rules-panel";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const IMPERATIVE = /\bCrie\b/;

const OLD_EMPTY =
  "Nenhuma despesa recorrente. Crie uma para lançar aluguel, assinaturas e outros custos fixos sozinha.";

function emptyTextProblems(text: string): string[] {
  const problems: string[] = [];
  if (text.length > EMPTY_TITLE_MAX) {
    problems.push(`${text.length} characters, the limit is ${EMPTY_TITLE_MAX}`);
  }
  const sentences = countSentences(text);
  if (sentences !== 1) {
    problems.push(`${sentences} sentences, expected 1`);
  }
  if (IMPERATIVE.test(text)) {
    problems.push("tells how to act, the button is on the line above");
  }
  return problems;
}

describe("emptyRulesText", () => {
  it("says only what is missing, in one short sentence and without repeating the button", () => {
    expect(emptyRulesText(0)).toBe("Nenhuma despesa recorrente.");
    expect(emptyTextProblems(emptyRulesText(0))).toEqual([]);
  });

  it("says every rule is paused, in the same short sentence, because the Pausadas filter is on the line above", () => {
    const text = emptyRulesText(2);
    expect(text).toBe("Todas as despesas recorrentes estão pausadas.");
    expect(emptyTextProblems(text)).toEqual([]);
  });

  it("says no rule is paused when the Pausadas filter is on and none is", () => {
    const text = emptyRulesText(2, "archived");
    expect(text).toBe("Nenhuma despesa recorrente pausada.");
    expect(emptyTextProblems(text)).toEqual([]);
  });

  it("rejects the former text by size, by the second sentence and by the command", () => {
    expect(emptyTextProblems(OLD_EMPTY)).toEqual([
      `${OLD_EMPTY.length} characters, the limit is ${EMPTY_TITLE_MAX}`,
      "2 sentences, expected 1",
      "tells how to act, the button is on the line above",
    ]);
  });
});
