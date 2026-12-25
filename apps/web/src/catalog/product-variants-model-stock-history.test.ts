import { describe, expect, it } from "vitest";
import {
  isStockHistoryRefusal,
  variantErrorMessage,
} from "./product-variants-model";

const STOCK_HISTORY =
  "Este produto já teve estoque, por isso não aceita variantes. Cadastre outro sem preencher “Quantos você tem agora” e crie as variantes nele. Depois zere o estoque deste e arquive.";
const CHANGED =
  "O produto mudou ou as variantes já foram configuradas. Confira as variantes e tente novamente.";
const REASON = "product_default_variant_stock_history_conflict";

const refusal = (code: string, reason?: string) => ({
  code,
  data: reason === undefined ? {} : { reason },
  defined: true,
  message: "x",
});

describe("a recusa de variantes por o produto já ter tido estoque", () => {
  it("diz o motivo e a saída, não que o produto mudou", () => {
    expect(variantErrorMessage(refusal("CONFLICT", REASON))).toBe(
      STOCK_HISTORY
    );
    expect(isStockHistoryRefusal(refusal("CONFLICT", REASON))).toBe(true);
  });

  it.each([
    ["sem motivo", refusal("CONFLICT")],
    ["de versão", refusal("CONFLICT", "product_version_conflict")],
    [
      "do SKU da variante padrão",
      refusal("CONFLICT", "product_default_variant_sku_conflict"),
    ],
  ])("o conflito %s segue com a frase de hoje", (_name, error) => {
    expect(variantErrorMessage(error)).toBe(CHANGED);
    expect(isStockHistoryRefusal(error)).toBe(false);
  });

  it("o motivo só vale num CONFLICT", () => {
    expect(isStockHistoryRefusal(refusal("BAD_REQUEST", REASON))).toBe(false);
    expect(variantErrorMessage(refusal("BAD_REQUEST", REASON))).toBe(
      "Revise os valores e as combinações informadas."
    );
  });
});
