import { describe, expect, it } from "vitest";
import { foldText } from "./fold-text";

describe("foldText", () => {
  it.each([
    ["Calça", "calca"],
    ["JOÃO", "joao"],
    ["Pão de Açúcar", "pao de acucar"],
    ["  a  ", "  a  "],
    ["", ""],
  ])("folds %j to %j", (input, expected) => {
    expect(foldText(input)).toBe(expected);
  });
});
