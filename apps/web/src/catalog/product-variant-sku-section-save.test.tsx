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
} from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductVariantSkuSection } from "./product-variant-sku-section";

const setVariantSku = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { setVariantSku } },
}));

const IN_USE = /já está em uso/;

const configurationOf = (
  version: number,
  skus: (string | null)[]
): ProductVariantConfigurationReadModel =>
  ({
    configured: true,
    options: [],
    productId: "p1",
    productVersion: version,
    variants: skus.map((sku, index) => ({
      id: `v${index + 1}`,
      isDefault: index === 0,
      listPrice: null,
      position: index + 1,
      sku,
      values: [{ optionName: "color", optionValueName: `Azul${index + 1}` }],
      version: 1,
    })),
  }) as unknown as ProductVariantConfigurationReadModel;

const answer = (
  configuration: ProductVariantConfigurationReadModel,
  changed = true
) => ({ changed, configuration, product: { id: "p1" } as ProductReadModel });

const duplicate = {
  code: "CONFLICT",
  data: { reason: "duplicate_sku" },
  defined: true,
  message: "Conflict",
  status: 409,
};

const reloaded = () => Promise.resolve({ ok: true as const });
const ignore = () => undefined;

function Host({ initial }: { initial: ProductVariantConfigurationReadModel }) {
  const [configuration, setConfiguration] = useState(initial);
  const handleUpdated = useCallback(
    (next: ProductVariantConfigurationReadModel) => setConfiguration(next),
    []
  );
  return (
    <ProductVariantSkuSection
      configuration={configuration}
      onReload={reloaded}
      onUpdated={handleUpdated}
      organizationId="o1"
      productId="p1"
    />
  );
}

const show = (skus: (string | null)[]) =>
  render(<Host initial={configurationOf(1, skus)} />);

const field = (n: number) =>
  screen.getByLabelText(`SKU · Cor: Azul${n}`) as HTMLInputElement;
const type = (n: number, value: string) =>
  fireEvent.change(field(n), { target: { value } });
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));

afterEach(() => {
  cleanup();
  setVariantSku.mockReset();
});

describe("SKU: o que vai ao servidor e o que fica no campo", () => {
  it("campo esvaziado apaga o SKU: o vazio é enviado", async () => {
    setVariantSku.mockResolvedValueOnce(
      answer(configurationOf(2, [null, null]))
    );
    show(["AAA", null]);
    type(1, "");
    save();
    await screen.findByText("SKU salvo.");
    expect(setVariantSku.mock.calls[0]?.[0]).toMatchObject({
      sku: "",
      variantId: "v1",
    });
    expect(field(1).value).toBe("");
  });

  it("um espaço na ponta, que o servidor não guarda, sai do campo depois de salvar", async () => {
    setVariantSku.mockResolvedValueOnce(
      answer(configurationOf(1, ["AAA", null]), false)
    );
    show(["AAA", null]);
    type(1, "AAA ");
    save();
    await screen.findByText("Nada mudou.");
    expect(field(1).value).toBe("AAA");
  });
});

describe("SKU: os avisos acompanham o que está na tela", () => {
  it("o repetido é dito com o código recusado, não com o primeiro enviado", async () => {
    setVariantSku
      .mockResolvedValueOnce(answer(configurationOf(2, ["BBB", null])))
      .mockRejectedValueOnce(duplicate);
    show([null, null]);
    type(1, "BBB");
    type(2, "CCC");
    save();
    expect(
      await screen.findByText(
        "O SKU CCC já está em uso por outra variante. Use outro código."
      )
    ).toBeTruthy();
  });

  it("digitar outro código tira o erro de repetido do campo", async () => {
    setVariantSku.mockRejectedValueOnce(duplicate);
    show([null, null]);
    type(1, "AAA");
    save();
    await screen.findByText(IN_USE);
    expect(field(1).getAttribute("aria-invalid")).toBe("true");
    type(1, "AAB");
    expect(screen.queryByText(IN_USE)).toBeNull();
    expect(field(1).getAttribute("aria-invalid")).toBeNull();
  });

  it("salvar de novo o mesmo código, já liberado, não deixa o erro ao lado do SKU salvo", async () => {
    setVariantSku
      .mockRejectedValueOnce(duplicate)
      .mockResolvedValueOnce(answer(configurationOf(2, ["AAA", null])));
    show([null, null]);
    type(1, "AAA");
    save();
    await screen.findByText(IN_USE);
    save();
    await screen.findByText("SKU salvo.");
    expect(screen.queryByText(IN_USE)).toBeNull();
    expect(field(1).getAttribute("aria-invalid")).toBeNull();
  });

  it("digitar de novo tira o aviso do que foi salvo antes", async () => {
    show([null, null]);
    save();
    await screen.findByText("Nada mudou.");
    type(1, "AAA");
    expect(screen.queryByText("Nada mudou.")).toBeNull();
  });

  it("ao tentar de novo, o erro anterior sai enquanto o envio anda", async () => {
    let finish: (value: unknown) => void = ignore;
    setVariantSku.mockRejectedValueOnce(new Error("boom")).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    show([null, null]);
    type(1, "AAA");
    save();
    await screen.findByRole("alert");
    save();
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => finish(answer(configurationOf(2, ["AAA", null]))));
    expect(screen.getByText("SKU salvo.")).toBeTruthy();
  });
});
