// @vitest-environment happy-dom
import type { ProductVariantConfigurationReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductVariantPriceSection } from "./product-variant-price-section";

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { setVariantListPrice: vi.fn() } },
}));

const INVALID = "Informe um valor em reais, como 59,90.";

const configurationOf = (
  version: number,
  prices: (string | null)[]
): ProductVariantConfigurationReadModel =>
  ({
    configured: true,
    options: [],
    productId: "p1",
    productVersion: version,
    variants: prices.map((listPrice, index) => ({
      id: `v${index + 1}`,
      isDefault: index === 0,
      listPrice,
      position: index + 1,
      sku: null,
      values: [{ optionName: "color", optionValueName: `Azul${index + 1}` }],
      version: 1,
    })),
  }) as unknown as ProductVariantConfigurationReadModel;

const reloaded = () => Promise.resolve({ ok: true as const });
const ignore = () => undefined;

const section = (configuration: ProductVariantConfigurationReadModel) => (
  <ProductVariantPriceSection
    configuration={configuration}
    onReload={reloaded}
    onUpdated={ignore}
    organizationId="o1"
    productId="p1"
  />
);

const field = (n: number) =>
  screen.getByLabelText(`Preço de tabela · Cor: Azul${n}`) as HTMLInputElement;
const type = (n: number, value: string) =>
  fireEvent.change(field(n), { target: { value } });
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
const invalid = (n: number) => field(n).getAttribute("aria-invalid");

afterEach(cleanup);

describe("preço de tabela: a releitura depois de um campo recusado", () => {
  it("a frase sai do campo que passou a ter um preço válido", () => {
    const view = render(section(configurationOf(1, [null, null])));
    type(1, "abc");
    save();
    expect(screen.getByText(INVALID)).toBeTruthy();

    view.rerender(section(configurationOf(2, ["59.90", null])));

    expect(field(1).value).toBe("59,90");
    expect(screen.queryByText(INVALID)).toBeNull();
    expect(invalid(1)).toBeNull();
  });

  it("o preço inválido que segue no campo continua com a frase", () => {
    const view = render(section(configurationOf(1, [null, null])));
    type(1, "abc");
    type(2, "xyz");
    save();

    view.rerender(section(configurationOf(2, ["59.90", null])));

    expect(invalid(1)).toBeNull();
    expect(field(2).value).toBe("xyz");
    expect(invalid(2)).toBe("true");
    expect(screen.getAllByText(INVALID)).toHaveLength(1);
  });
});
