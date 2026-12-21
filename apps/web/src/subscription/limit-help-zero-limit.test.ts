import { describe, expect, it } from "vitest";
import { limitUsageText } from "./limit-help-model";

describe("limitUsageText com limite zero", () => {
  it("fala no plural quando o limite é 0: o singular é só do limite 1", () => {
    expect(limitUsageText({ max: 0, subject: "variants", used: 0 })).toBe(
      "Você usa 0 de 0 variantes no plano Free."
    );
    expect(limitUsageText({ max: 0, subject: "images", used: 0 })).toBe(
      "Você usa 0 de 0 imagens no plano Free."
    );
    expect(limitUsageText({ max: 0, subject: "goals", used: 1 })).toBe(
      "Você usa 1 de 0 metas em andamento no plano Free."
    );
  });
});
