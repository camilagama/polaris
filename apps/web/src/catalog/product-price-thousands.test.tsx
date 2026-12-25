// @vitest-environment happy-dom
import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  emptyOpeningDraft,
  PRICE_INVALID,
  validateOpening,
} from "./product-opening-model";
import { ProductVariantPriceSection } from "./product-variant-price-section";

const setVariantListPrice = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { setVariantListPrice } },
}));

afterEach(() => {
  cleanup();
  setVariantListPrice.mockReset();
});

const draft = (fields: Partial<typeof emptyOpeningDraft>) => ({
  ...emptyOpeningDraft,
  ...fields,
});

describe("preço do produto novo com ponto de milhar", () => {
  it("1.250,00 vai como 1250.00", () => {
    expect(validateOpening(draft({ listPrice: "1.250,00" }))).toEqual({
      errors: {},
      value: { initialStock: null, listPrice: "1250.00" },
    });
  });

  it("o custo do estoque inicial aceita 12.345,678", () => {
    expect(
      validateOpening(draft({ quantity: "2", unitCost: "12.345,678" })).value
        ?.initialStock
    ).toEqual({ quantity: 2, unitCost: "12345.678" });
  });

  it.each(["1.250", "1.234.567", "12.50,00", "1.250,000", "R$ 1.250,00"])(
    "o preço %s segue recusado, como antes",
    (listPrice) => {
      expect(validateOpening(draft({ listPrice })).errors).toEqual({
        listPrice: PRICE_INVALID,
      });
    }
  );
});

const configuration = {
  configured: true,
  options: [],
  productId: "p1",
  productVersion: 1,
  variants: [
    {
      id: "v1",
      isDefault: true,
      listPrice: null,
      position: 1,
      sku: null,
      values: [{ optionName: "color", optionValueName: "Azul" }],
      version: 1,
    },
  ],
} as unknown as ProductVariantConfigurationReadModel;

const ignore = () => undefined;
const reloaded = () => Promise.resolve({ ok: true as const });

describe("preço da variante com ponto de milhar", () => {
  it("1.250,00 vai como 1250.00", async () => {
    setVariantListPrice.mockResolvedValue({
      changed: true,
      configuration,
      product: { id: "p1" } as ProductReadModel,
    });
    render(
      <ProductVariantPriceSection
        configuration={configuration}
        onReload={reloaded}
        onUpdated={ignore}
        organizationId="o1"
        productId="p1"
      />
    );

    fireEvent.change(screen.getByLabelText("Preço de tabela · Cor: Azul"), {
      target: { value: "1.250,00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar preço" }));

    await screen.findByText("Preço salvo.");
    expect(setVariantListPrice).toHaveBeenCalledWith(
      expect.objectContaining({ listPrice: "1250.00", variantId: "v1" })
    );
  });
});
