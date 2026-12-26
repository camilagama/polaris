// @vitest-environment happy-dom
import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductVariantPriceSection } from "./product-variant-price-section";

const setVariantListPrice = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { setVariantListPrice } },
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

const answer = (
  configuration: ProductVariantConfigurationReadModel,
  changed = true
) => ({ changed, configuration, product: { id: "p1" } as ProductReadModel });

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

function Host({ initial }: { initial: ProductVariantConfigurationReadModel }) {
  const [configuration, setConfiguration] = useState(initial);
  const handleUpdated = useCallback(
    (next: ProductVariantConfigurationReadModel) => setConfiguration(next),
    []
  );
  return (
    <ProductVariantPriceSection
      configuration={configuration}
      onReload={reloaded}
      onUpdated={handleUpdated}
      organizationId="o1"
      productId="p1"
    />
  );
}

const show = (prices: (string | null)[]) =>
  render(<Host initial={configurationOf(1, prices)} />);

const field = (n: number) =>
  screen.getByLabelText(`Preço de tabela · Cor: Azul${n}`) as HTMLInputElement;
const type = (n: number, value: string) =>
  fireEvent.change(field(n), { target: { value } });
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
const invalid = (n: number) => field(n).getAttribute("aria-invalid");

afterEach(() => {
  cleanup();
  setVariantListPrice.mockReset();
});

describe("preço de tabela: o que se lê quando o servidor recusa", () => {
  it.each([
    ["FORBIDDEN", "Sua conta não tem acesso a esta ação."],
    ["UNAUTHORIZED", "O preço não foi salvo."],
  ])("%s: diz “%s”", async (code, text) => {
    setVariantListPrice.mockRejectedValueOnce({ code });
    show([null, null]);
    type(1, "10");
    save();
    expect(await screen.findByText(text)).toBeTruthy();
  });
});

describe("preço de tabela: campos recusados antes de enviar", () => {
  it("corrigir um campo não apaga o erro do outro", () => {
    show([null, null]);
    type(1, "abc");
    type(2, "xyz");
    save();
    expect(invalid(1)).toBe("true");
    expect(invalid(2)).toBe("true");
    type(1, "10");
    expect(invalid(1)).toBeNull();
    expect(invalid(2)).toBe("true");
    expect(screen.getByText(INVALID)).toBeTruthy();
  });

  it("com vários recusados, o foco vai ao primeiro", async () => {
    show([null, null, null]);
    type(2, "abc");
    type(3, "xyz");
    save();
    await waitFor(() => expect(document.activeElement).toBe(field(2)));
  });

  it("o erro sai no envio seguinte quando outra leitura já trouxe um preço válido ao campo", async () => {
    const { rerender } = render(section(configurationOf(1, [null, null])));
    type(1, "abc");
    save();
    expect(invalid(1)).toBe("true");
    rerender(section(configurationOf(2, ["30.00", null])));
    expect(field(1).value).toBe("30,00");
    save();
    expect(await screen.findByText("Nada mudou.")).toBeTruthy();
    expect(invalid(1)).toBeNull();
    expect(screen.queryByText(INVALID)).toBeNull();
  });
});

describe("preço de tabela: o que vai ao servidor e o que fica na tela", () => {
  it("campo esvaziado tira o preço: vai sem valor, nunca zero", async () => {
    setVariantListPrice.mockResolvedValueOnce(
      answer(configurationOf(2, [null, null]))
    );
    show(["10.00", null]);
    type(1, "");
    save();
    await screen.findByText("Preço salvo.");
    expect(setVariantListPrice.mock.calls[0]?.[0]).toMatchObject({
      listPrice: null,
      variantId: "v1",
    });
  });

  it("o mesmo valor escrito de outro jeito volta à forma salva depois de salvar", async () => {
    setVariantListPrice.mockResolvedValueOnce(
      answer(configurationOf(1, ["49.90", null]), false)
    );
    show(["49.90", null]);
    type(1, "49,9");
    save();
    await screen.findByText("Nada mudou.");
    expect(field(1).value).toBe("49,90");
  });

  it("digitar de novo tira o aviso do que foi salvo antes", async () => {
    show([null, null]);
    save();
    await screen.findByText("Nada mudou.");
    type(1, "10");
    expect(screen.queryByText("Nada mudou.")).toBeNull();
  });

  it("ao tentar de novo, o erro anterior sai enquanto o envio anda", async () => {
    let finish: (value: unknown) => void = ignore;
    setVariantListPrice
      .mockRejectedValueOnce(new Error("boom"))
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        })
      );
    show([null, null]);
    type(1, "10");
    save();
    await screen.findByRole("alert");
    save();
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => finish(answer(configurationOf(2, ["10.00", null]))));
    expect(screen.getByText("Preço salvo.")).toBeTruthy();
  });
});
