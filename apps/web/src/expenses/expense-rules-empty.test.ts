import { describe, expect, it, vi } from "vitest";
import { EMPTY_TITLE_MAX } from "@/ui/empty-state";
import { emptyRulesText } from "./expense-rules-panel";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const IMPERATIVE = /\bCrie\b/;
const SENTENCE_END = /(?<!\bvs)[.!?…]+(?=\s|$)/g;

const OLD_EMPTY =
  "Nenhuma despesa recorrente. Crie uma para lançar aluguel, assinaturas e outros custos fixos sozinha.";

function emptyTextProblems(text: string): string[] {
  const problems: string[] = [];
  if (text.length > EMPTY_TITLE_MAX) {
    problems.push(`${text.length} characters, the limit is ${EMPTY_TITLE_MAX}`);
  }
  const sentences = (text.match(SENTENCE_END) ?? []).length;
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

  it("points at the paused toggle when every rule is paused", () => {
    const text = emptyRulesText(2);
    expect(text).toContain("pausadas");
    expect(text).toContain("Incluir pausadas");
  });

  it("rejects the former text by size, by the second sentence and by the command", () => {
    expect(emptyTextProblems(OLD_EMPTY)).toEqual([
      `${OLD_EMPTY.length} characters, the limit is ${EMPTY_TITLE_MAX}`,
      "2 sentences, expected 1",
      "tells how to act, the button is on the line above",
    ]);
  });
});
