// @vitest-environment happy-dom
import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UnsentWorkScope, useUnsentWorkScope } from "../lib/unsent-work";
import { ProductVariantPriceSection } from "./product-variant-price-section";
import { ProductVariantSkuSection } from "./product-variant-sku-section";
import { editNotice } from "./products-page-parts";

const reloaded = () => Promise.resolve({ ok: true as const });

/**
 * Each section of the variants that saves one value per variant (the SKU, the list price) has one save button at the end
 * of the list, not one per row: it sends only the values that changed, one after the other, each with the version the
 * last answer brought.
 */
const setVariantSku = vi.hoisted(() => vi.fn());
const setVariantListPrice = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { setVariantListPrice, setVariantSku } },
}));

const variant = (n: number, sku: string | null, listPrice: string | null) => ({
  id: `v${n}`,
  isDefault: n === 1,
  listPrice,
  position: n,
  sku,
  values: [{ optionName: "color" as const, optionValueName: `Azul${n}` }],
  version: 1,
});

const configurationOf = (
  version: number,
  rows: { listPrice?: string | null; sku?: string | null }[]
): ProductVariantConfigurationReadModel =>
  ({
    configured: true,
    options: [],
    productId: "p1",
    productVersion: version,
    variants: rows.map((row, index) =>
      variant(index + 1, row.sku ?? null, row.listPrice ?? null)
    ),
  }) as unknown as ProductVariantConfigurationReadModel;

const answer = (
  configuration: ProductVariantConfigurationReadModel,
  changed = true
) => ({
  changed,
  configuration,
  product: { id: "p1" } as ProductReadModel,
});

afterEach(() => {
  cleanup();
  setVariantSku.mockReset();
  setVariantListPrice.mockReset();
});

type Section = typeof ProductVariantSkuSection;

/** The section on a parent that keeps the configuration it is told about, as the panel does. */
function Host({
  Component,
  initial,
}: {
  Component: Section | typeof ProductVariantPriceSection;
  initial: ProductVariantConfigurationReadModel;
}) {
  const [configuration, setConfiguration] = useState(initial);
  const handleUpdated = useCallback(
    (next: ProductVariantConfigurationReadModel) => setConfiguration(next),
    []
  );
  return (
    <Component
      configuration={configuration}
      onReload={reloaded}
      onUpdated={handleUpdated}
      organizationId="o1"
      productId="p1"
    />
  );
}

const showSku = (initial: ProductVariantConfigurationReadModel) =>
  render(<Host Component={ProductVariantSkuSection} initial={initial} />);
const showPrice = (initial: ProductVariantConfigurationReadModel) =>
  render(<Host Component={ProductVariantPriceSection} initial={initial} />);

describe("SKU: one button for the section", () => {
  it("has one button, named in the plural for several variants and in the singular for one", () => {
    showSku(configurationOf(1, [{}, {}]));
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Salvar SKUs" })).toBeTruthy();
    cleanup();
    showSku(configurationOf(1, [{}]));
    expect(screen.getByRole("button", { name: "Salvar SKU" })).toBeTruthy();
  });

  it("sends only the SKUs that changed, one after the other, each with the version the last answer brought", async () => {
    const start = configurationOf(1, [{}, {}, {}]);
    const afterFirst = configurationOf(2, [{ sku: "AAA" }, {}, {}]);
    const afterSecond = configurationOf(3, [
      { sku: "AAA" },
      {},
      { sku: "CCC" },
    ]);
    setVariantSku
      .mockResolvedValueOnce(answer(afterFirst))
      .mockResolvedValueOnce(answer(afterSecond));
    showSku(start);
    fireEvent.change(screen.getByLabelText("SKU · Cor: Azul1"), {
      target: { value: "AAA" },
    });
    fireEvent.change(screen.getByLabelText("SKU · Cor: Azul3"), {
      target: { value: "CCC" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
    await screen.findByText("SKUs salvos.");
    expect(setVariantSku).toHaveBeenCalledTimes(2);
    expect(setVariantSku.mock.calls[0]?.[0]).toMatchObject({
      expectedVersion: 1,
      sku: "AAA",
      variantId: "v1",
    });
    expect(setVariantSku.mock.calls[1]?.[0]).toMatchObject({
      expectedVersion: 2,
      sku: "CCC",
      variantId: "v3",
    });
  });

  it("with nothing changed it sends nothing and says Nada mudou.", async () => {
    showSku(configurationOf(1, [{ sku: "AAA" }, {}]));
    fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
    await screen.findByText("Nada mudou.");
    expect(setVariantSku).not.toHaveBeenCalled();
  });

  it("a SKU that another variant already has stops at its field, names it and keeps the focus there", async () => {
    const afterFirst = configurationOf(2, [{ sku: "AAA" }, {}, {}]);
    setVariantSku
      .mockResolvedValueOnce(answer(afterFirst))
      .mockRejectedValueOnce({
        code: "CONFLICT",
        data: { reason: "duplicate_sku" },
        defined: true,
        message: "Conflict",
        status: 409,
      });
    showSku(configurationOf(1, [{}, {}, {}]));
    fireEvent.change(screen.getByLabelText("SKU · Cor: Azul1"), {
      target: { value: "AAA" },
    });
    fireEvent.change(screen.getByLabelText("SKU · Cor: Azul2"), {
      target: { value: "AAA" },
    });
    fireEvent.change(screen.getByLabelText("SKU · Cor: Azul3"), {
      target: { value: "CCC" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
    await screen.findByText(
      "O SKU AAA já está em uso por outra variante. Use outro código."
    );
    // the first was saved, the second was refused, the third was never sent
    expect(setVariantSku).toHaveBeenCalledTimes(2);
    const refused = screen.getByLabelText(
      "SKU · Cor: Azul2"
    ) as HTMLInputElement;
    expect(refused.value).toBe("AAA");
    expect(refused.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(refused));
    expect(
      (screen.getByLabelText("SKU · Cor: Azul3") as HTMLInputElement).value
    ).toBe("CCC");
  });

  it("a SKU over the limit keeps the button reachable and reading the count, and sends nothing", () => {
    showSku(configurationOf(1, [{}, {}]));
    fireEvent.change(screen.getByLabelText("SKU · Cor: Azul2"), {
      target: { value: "A".repeat(71) },
    });
    const button = screen.getByRole("button", { name: "Salvar SKUs" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(
      document.getElementById(button.getAttribute("aria-describedby") ?? "")
        ?.textContent
    ).toContain("Use até 64 caracteres. Agora são 71.");
    fireEvent.click(button);
    expect(setVariantSku).not.toHaveBeenCalled();
  });

  it("saving with a SKU over the limit takes the focus to the first such field, among many variants", async () => {
    showSku(
      configurationOf(
        1,
        Array.from({ length: 12 }, () => ({}))
      )
    );
    for (const n of [4, 9]) {
      fireEvent.change(screen.getByLabelText(`SKU · Cor: Azul${n}`), {
        target: { value: "A".repeat(71) },
      });
    }
    const last = screen.getByLabelText("SKU · Cor: Azul12") as HTMLInputElement;
    last.focus();
    expect(document.activeElement).toBe(last);
    fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
    const first = screen.getByLabelText("SKU · Cor: Azul4") as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(first));
    expect(first.getAttribute("aria-invalid")).toBe("true");
    expect(setVariantSku).not.toHaveBeenCalled();
  });
});

describe("list price: one button for the section", () => {
  it("sends only the prices that changed, one after the other, with the version of the last answer", async () => {
    const start = configurationOf(1, [{}, {}, {}]);
    const afterFirst = configurationOf(2, [{ listPrice: "49.90" }, {}, {}]);
    const afterSecond = configurationOf(3, [
      { listPrice: "49.90" },
      { listPrice: "59.00" },
      {},
    ]);
    setVariantListPrice
      .mockResolvedValueOnce(answer(afterFirst))
      .mockResolvedValueOnce(answer(afterSecond));
    showPrice(start);
    expect(
      screen.getAllByRole("button").map((button) => button.textContent)
    ).toEqual(["Usar o primeiro preço em todas", "Salvar preços"]);
    fireEvent.change(screen.getByLabelText("Preço de tabela · Cor: Azul1"), {
      target: { value: "49,90" },
    });
    fireEvent.change(screen.getByLabelText("Preço de tabela · Cor: Azul2"), {
      target: { value: "59" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
    await screen.findByText("Preços salvos.");
    expect(setVariantListPrice).toHaveBeenCalledTimes(2);
    expect(setVariantListPrice.mock.calls[0]?.[0]).toMatchObject({
      expectedVersion: 1,
      listPrice: "49.90",
      variantId: "v1",
    });
    expect(setVariantListPrice.mock.calls[1]?.[0]).toMatchObject({
      expectedVersion: 2,
      listPrice: "59.00",
      variantId: "v2",
    });
    // the saved text comes back in the Brazilian form
    expect(
      (
        screen.getByLabelText(
          "Preço de tabela · Cor: Azul2"
        ) as HTMLInputElement
      ).value
    ).toBe("59,00");
  });

  it("a text that is not a price is said at its field with the sentence and aria-invalid, and nothing is sent", async () => {
    showPrice(configurationOf(1, [{}, {}]));
    const field = screen.getByLabelText("Preço de tabela · Cor: Azul1");
    fireEvent.change(field, { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
    expect(
      screen.getByText("Informe um valor em reais, como 59,90.")
    ).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(setVariantListPrice).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "5" } });
    expect(field.getAttribute("aria-invalid")).toBeNull();
  });

  it("a failure stops the run and says it as an alert; what was sent before stays saved", async () => {
    const afterFirst = configurationOf(2, [{ listPrice: "10.00" }, {}]);
    setVariantListPrice
      .mockResolvedValueOnce(answer(afterFirst))
      .mockRejectedValueOnce(new Error("boom"));
    showPrice(configurationOf(1, [{}, {}]));
    fireEvent.change(screen.getByLabelText("Preço de tabela · Cor: Azul1"), {
      target: { value: "10" },
    });
    fireEvent.change(screen.getByLabelText("Preço de tabela · Cor: Azul2"), {
      target: { value: "20" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
    await screen.findByRole("alert");
    expect(setVariantListPrice).toHaveBeenCalledTimes(2);
    expect(
      (
        screen.getByLabelText(
          "Preço de tabela · Cor: Azul1"
        ) as HTMLInputElement
      ).value
    ).toBe("10,00");
    expect(
      (
        screen.getByLabelText(
          "Preço de tabela · Cor: Azul2"
        ) as HTMLInputElement
      ).value
    ).toBe("20");
  });

  it("with nothing changed it sends nothing and says Nada mudou.", async () => {
    showPrice(configurationOf(1, [{ listPrice: "10.00" }, {}]));
    fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
    await screen.findByText("Nada mudou.");
    expect(setVariantListPrice).not.toHaveBeenCalled();
  });
});

/** The section under the scope the dialog's tab gives it, with the notice the dialog writes from what the scope reports. */
function TabNotice({
  Component,
}: {
  Component: Section | typeof ProductVariantPriceSection;
}) {
  const [report, unsent, saves] = useUnsentWorkScope();
  const product = { id: "p1", name: "Camiseta" } as ProductReadModel;
  return (
    <UnsentWorkScope value={report}>
      <Host Component={Component} initial={configurationOf(1, [{}, {}])} />
      <p data-testid="dialog-notice">
        {unsent
          ? editNotice(product, false, [{ saves, tab: "variantes" }])
          : ""}
      </p>
    </UnsentWorkScope>
  );
}

describe("o aviso do diálogo com valores digitados e não salvos", () => {
  it.each([
    ["Salvar SKUs", "SKU · Cor: Azul1", ProductVariantSkuSection],
    [
      "Salvar preços",
      "Preço de tabela · Cor: Azul1",
      ProductVariantPriceSection,
    ],
  ] as const)(
    "com várias variantes, manda ao botão %s",
    async (label, field, Component) => {
      render(<TabNotice Component={Component} />);
      expect(screen.getByTestId("dialog-notice").textContent).toBe("");
      fireEvent.change(screen.getByLabelText(field), {
        target: { value: "49,90" },
      });
      await waitFor(() =>
        expect(screen.getByTestId("dialog-notice").textContent).toBe(
          `Falta tocar em ${label} na aba Variantes.`
        )
      );
    }
  );
});
