import type { ProductVariantOptionName } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  productOptionValues,
  validateVariantDrafts,
} from "./product-variants-model";

const OPTIONS: ProductVariantOptionName[] = ["color", "size"];

function validate(color: string) {
  const lines = { color, model: "", size: "P" };
  return validateVariantDrafts(OPTIONS, productOptionValues(lines), [
    { values: { color: color.split("\n")[0] ?? "", size: "P" } },
  ]);
}

describe("limite de 80 caracteres por valor de opção", () => {
  it("aceita um valor de exatamente 80 caracteres e trava o de 81", () => {
    const within = validate("a".repeat(80));
    expect(within.tooLongOptions).toEqual([]);
    expect(within.addBlocker).toBeNull();
    expect(within.canAdd).toBe(true);
    expect(within.canSubmit).toBe(true);

    const over = validate("a".repeat(81));
    expect(over.tooLongOptions).toEqual(["color"]);
    expect(over.addBlocker).toBe("invalid_values");
    expect(over.canAdd).toBe(false);
    expect(over.canSubmit).toBe(false);
  });

  it("conta pontos de código: 80 emojis cabem e 81 não", () => {
    const emoji = "\u{1F600}";
    expect(validate(emoji.repeat(80)).tooLongOptions).toEqual([]);
    expect(validate(emoji.repeat(81)).tooLongOptions).toEqual(["color"]);
  });

  it("um valor de 80 entre outros valores não marca a opção", () => {
    const result = validate(`Azul\n${"a".repeat(80)}\nPreta`);
    expect(result.tooLongOptions).toEqual([]);
    expect(result.addBlocker).toBeNull();
  });

  it("marca a opção que passa, seja qual for, e o trim vem antes da contagem", () => {
    const lines = { color: "Azul", model: "", size: "a".repeat(81) };
    const result = validateVariantDrafts(OPTIONS, productOptionValues(lines), [
      { values: { color: "Azul", size: "a".repeat(81) } },
    ]);
    expect(result.tooLongOptions).toEqual(["size"]);
    expect(validate(`  ${"a".repeat(80)}  `).tooLongOptions).toEqual([]);
  });
});
