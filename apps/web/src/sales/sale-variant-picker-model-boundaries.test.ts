import { describe, expect, it, vi } from "vitest";
import { STOCK_QUERY_MAX } from "../catalog/products-link-model";
import {
  pickerView,
  rereadLinesForCover,
  variantSearchText,
} from "./sale-variant-picker-model";

describe("pickerView: a busca sem resposta cita o texto que o servidor leu", () => {
  it("com um texto maior que o teto, a mensagem cita só o trecho buscado", () => {
    const query = `  ${"a".repeat(STOCK_QUERY_MAX)}zzz  `;
    const searched = variantSearchText(query);
    expect(searched).toBe("a".repeat(STOCK_QUERY_MAX));

    const view = pickerView(
      {
        status: "ready",
        value: { answeredFor: searched, entries: [], more: false },
      },
      query
    );

    expect(view).toEqual({
      href: "/products?novo=1",
      kind: "no-match",
      message: `Nenhuma variante com “${searched}”. Confira o nome, a variante ou o SKU.`,
    });
  });
});

describe("rereadLinesForCover: a leitura que falha não vira erro solto", () => {
  it("a falha da releitura é engolida, sem rejeição não tratada", () => {
    const catchSpy = vi.fn();
    const read = vi.fn(
      () => ({ catch: catchSpy }) as unknown as Promise<unknown>
    );

    rereadLinesForCover({
      local: false,
      openVariantIds: ["v1"],
      read,
      seen: false,
      withCover: true,
    });

    expect(read).toHaveBeenCalledWith(["v1"]);
    expect(catchSpy).toHaveBeenCalledTimes(1);
    const onFailure = catchSpy.mock.calls[0]?.[0] as (
      error: unknown
    ) => unknown;
    expect(onFailure(new Error("rede"))).toBeUndefined();
  });
});
