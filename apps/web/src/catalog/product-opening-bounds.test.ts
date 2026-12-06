import { describe, expect, it } from "vitest";
import {
  emptyOpeningDraft,
  QUANTITY_INVALID,
  validateOpening,
} from "./product-opening-model";

const draft = (fields: Partial<typeof emptyOpeningDraft>) => ({
  ...emptyOpeningDraft,
  ...fields,
});

describe("quantidade de abertura com espaços em volta", () => {
  it("lê ' 12 ' como 12 unidades", () => {
    expect(validateOpening(draft({ quantity: " 12 " }))).toEqual({
      errors: {},
      value: {
        initialStock: { quantity: 12, unitCost: null },
        listPrice: null,
      },
    });
  });

  it("lê tabulação e quebra de linha em volta como espaço", () => {
    expect(
      validateOpening(draft({ quantity: "\t7\n" })).value?.initialStock
    ).toEqual({ quantity: 7, unitCost: null });
  });

  it("trata só espaços como quantidade vazia, sem erro", () => {
    expect(validateOpening(draft({ quantity: "   " }))).toEqual({
      errors: {},
      value: { initialStock: null, listPrice: null },
    });
  });

  it("continua recusando espaço no meio do número", () => {
    expect(validateOpening(draft({ quantity: " 1 2 " })).errors).toEqual({
      quantity: QUANTITY_INVALID,
    });
  });
});
