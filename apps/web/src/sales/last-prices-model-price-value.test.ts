import { describe, expect, it } from "vitest";
import {
  pricesForVariantChange,
  type RememberedPrices,
  suggestionHint,
} from "./last-prices-model";

const VARIANT = "0199c2d0-0000-7000-8000-0000000000b1";
const OLD = { chargedUnitPrice: "1250,00", listedUnitPrice: "1250,00" };
const NEXT = { chargedUnitPrice: "900,00", listedUnitPrice: "900,00" };

describe("trocar a variante compara o preço pelo valor", () => {
  it.each(["1250", "1.250,00", "1250.00"])(
    "preço anterior reescrito como %j não conta como digitado",
    (written) => {
      expect(
        pricesForVariantChange(
          { chargedUnitPrice: written, listedUnitPrice: written },
          OLD,
          NEXT
        )
      ).toEqual({ ...NEXT, keptTyped: false });
    }
  );

  it("cobrado digitado no mesmo valor da variante nova fica como foi escrito, sem aviso", () => {
    expect(
      pricesForVariantChange(
        { chargedUnitPrice: "900", listedUnitPrice: "1250,00" },
        OLD,
        NEXT
      )
    ).toEqual({
      chargedUnitPrice: "900",
      keptTyped: false,
      listedUnitPrice: "900,00",
    });
  });

  it("um centavo a mais continua sendo preço digitado, com aviso", () => {
    expect(
      pricesForVariantChange(
        { chargedUnitPrice: "1.250,01", listedUnitPrice: "1.250,00" },
        OLD,
        NEXT
      )
    ).toEqual({
      chargedUnitPrice: "1.250,01",
      keptTyped: true,
      listedUnitPrice: "900,00",
    });
  });

  it("um texto pela metade continua contando como digitado", () => {
    expect(
      pricesForVariantChange(
        { chargedUnitPrice: "1250,", listedUnitPrice: "1250,00" },
        OLD,
        NEXT
      )
    ).toEqual({
      chargedUnitPrice: "1250,",
      keptTyped: true,
      listedUnitPrice: "900,00",
    });
  });
});

describe("a dica da última venda compara o preço pelo valor", () => {
  const prices: RememberedPrices = {
    [VARIANT]: { charged: "1250.00", listed: "1250.00", on: "2026-10-13" },
  };
  it("continua enquanto o valor é o sugerido, escrito de outro jeito", () => {
    expect(
      suggestionHint(prices, {
        chargedUnitPrice: "1.250,00",
        listedUnitPrice: "1250",
        variantId: VARIANT,
      })
    ).toContain("13/10/2026");
  });

  it("sai quando o valor muda", () => {
    expect(
      suggestionHint(prices, {
        chargedUnitPrice: "1.250,01",
        listedUnitPrice: "1250,00",
        variantId: VARIANT,
      })
    ).toBeNull();
  });
});
