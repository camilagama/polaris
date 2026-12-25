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
import { userEvent } from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductVariantPriceSection } from "./product-variant-price-section";

const setVariantListPrice = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { setVariantListPrice } },
}));

const COPY = "Usar o primeiro preço em todas";
const NEEDS_FIRST = "Preencha o preço da primeira variante.";
const COPIED = "Preço copiado. Toque em “Salvar preços” para gravar.";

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

const answer = (version: number, prices: (string | null)[]) => ({
  changed: true,
  configuration: configurationOf(version, prices),
  product: { id: "p1" } as ProductReadModel,
});

const reloaded = () => Promise.resolve({ ok: true as const });
const ignore = () => undefined;

/** The section on a parent that keeps the configuration it is told about, as the panel does. */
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
const values = (count: number) =>
  Array.from({ length: count }, (_, index) => field(index + 1).value);
const copyButton = () =>
  screen.getByRole("button", { name: COPY }) as HTMLButtonElement;
const saveButton = () => screen.getByRole("button", { name: "Salvar preços" });
const copiedRegion = () =>
  screen.queryAllByRole("status").find((node) => node.textContent === COPIED);
const descriptionOf = (element: HTMLElement) =>
  document.getElementById(element.getAttribute("aria-describedby") ?? "")
    ?.textContent;

afterEach(() => {
  cleanup();
  setVariantListPrice.mockReset();
});

describe("Usar o primeiro preço em todas", () => {
  it("fills every field with the first price and saves nothing until Salvar preços", async () => {
    setVariantListPrice
      .mockResolvedValueOnce(answer(2, ["59.90", "59.90", null]))
      .mockResolvedValueOnce(answer(3, ["59.90", "59.90", "59.90"]));
    show(["59.90", "10.00", null]);
    fireEvent.click(copyButton());
    expect(values(3)).toEqual(["59,90", "59,90", "59,90"]);
    expect(setVariantListPrice).not.toHaveBeenCalled();
    fireEvent.click(saveButton());
    await screen.findByText("Preços salvos.");
    expect(setVariantListPrice.mock.calls.map(([input]) => input)).toEqual([
      expect.objectContaining({ listPrice: "59.90", variantId: "v2" }),
      expect.objectContaining({ listPrice: "59.90", variantId: "v3" }),
    ]);
  });

  it("copies what was just typed in the first field, not only what is saved", () => {
    show([null, "10.00"]);
    type(1, "25");
    fireEvent.click(copyButton());
    expect(values(2)).toEqual(["25", "25"]);
  });

  it.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["not a price", "abc"],
    ["with a thousands separator", "1.234,50"],
  ])(
    "with the first field %s it is aria-disabled, says why and keeps the other prices",
    (_case, text) => {
      show(["59.90", "10.00", "20.00"]);
      type(1, text);
      const button = copyButton();
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.hasAttribute("disabled")).toBe(false);
      expect(descriptionOf(button)).toBe(NEEDS_FIRST);
      fireEvent.click(button);
      expect(values(3).slice(1)).toEqual(["10,00", "20,00"]);
      expect(copiedRegion()).toBeUndefined();
      expect(setVariantListPrice).not.toHaveBeenCalled();
    }
  );

  it("with a valid first price it is on and no reason is on the screen", () => {
    show(["59.90", null]);
    expect(copyButton().getAttribute("aria-disabled")).toBeNull();
    expect(copyButton().getAttribute("aria-describedby")).toBeNull();
    expect(screen.queryByText(NEEDS_FIRST)).toBeNull();
  });

  it("is not there with one variant, and is there, under the first field, with two", () => {
    render(<Host initial={configurationOf(1, ["59.90"])} />);
    expect(screen.queryByRole("button", { name: COPY })).toBeNull();
    cleanup();
    show(["59.90", null]);
    const following = Node.DOCUMENT_POSITION_FOLLOWING;
    // biome-ignore lint/suspicious/noBitwiseOperators: the DOM answers the order as a bit mask
    expect(field(1).compareDocumentPosition(copyButton()) & following).toBe(
      following
    );
    // biome-ignore lint/suspicious/noBitwiseOperators: the DOM answers the order as a bit mask
    expect(copyButton().compareDocumentPosition(field(2)) & following).toBe(
      following
    );
  });

  it("after copying, one variant can be changed by hand before saving", async () => {
    setVariantListPrice
      .mockResolvedValueOnce(answer(2, ["59.90", "70.00", null]))
      .mockResolvedValueOnce(answer(3, ["59.90", "70.00", "59.90"]));
    show(["59.90", null, null]);
    fireEvent.click(copyButton());
    type(2, "70");
    expect(values(3)).toEqual(["59,90", "70", "59,90"]);
    fireEvent.click(saveButton());
    await screen.findByText("Preços salvos.");
    expect(setVariantListPrice.mock.calls.map(([input]) => input)).toEqual([
      expect.objectContaining({ listPrice: "70.00", variantId: "v2" }),
      expect.objectContaining({ listPrice: "59.90", variantId: "v3" }),
    ]);
  });

  it("is off like the fields while the save is in flight, without the reason", async () => {
    let finish: (value: unknown) => void = ignore;
    setVariantListPrice.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    show(["59.90", "10.00"]);
    // the first price is being erased: the reason would show if the save in flight did not hide it
    type(1, "");
    fireEvent.click(saveButton());
    expect(copyButton().disabled).toBe(true);
    expect(copyButton().getAttribute("aria-disabled")).toBeNull();
    expect(copyButton().getAttribute("aria-describedby")).toBeNull();
    expect(field(1).disabled).toBe(true);
    expect(screen.queryByText(NEEDS_FIRST)).toBeNull();
    await act(async () => finish(answer(2, [null, "10.00"])));
    expect(copyButton().disabled).toBe(false);
    expect(screen.getByText(NEEDS_FIRST)).toBeTruthy();
  });

  it("is not a submit button: its click sends no form, and Enter in a field still saves", async () => {
    setVariantListPrice.mockResolvedValueOnce(answer(2, ["59.90", "59.90"]));
    const user = userEvent.setup();
    show(["59.90", null]);
    const submitted = vi.fn();
    copyButton().closest("form")?.addEventListener("submit", submitted);
    expect(copyButton().type).toBe("button");
    await user.click(copyButton());
    expect(submitted).not.toHaveBeenCalled();
    expect(setVariantListPrice).not.toHaveBeenCalled();
    await user.type(field(1), "{Enter}");
    await screen.findByText("Preço salvo.");
    expect(submitted).toHaveBeenCalledTimes(1);
    expect(setVariantListPrice).toHaveBeenCalledTimes(1);
  });

  it("says Preço copiado in a status region that was already on the screen", () => {
    show(["59.90", null]);
    const regions = screen.getAllByRole("status");
    fireEvent.click(copyButton());
    const region = copiedRegion();
    expect(region).toBeDefined();
    expect(regions).toContain(region);
  });

  it("drops Preço copiado when a price is changed, even back to the copied one", () => {
    show(["59.90", null]);
    fireEvent.click(copyButton());
    type(2, "70");
    expect(copiedRegion()).toBeUndefined();
    type(2, "59,90");
    expect(copiedRegion()).toBeUndefined();
  });

  it("drops Preço copiado on save, also when the save fails and the copied prices stay", async () => {
    setVariantListPrice.mockRejectedValueOnce(new Error("boom"));
    show(["59.90", null]);
    fireEvent.click(copyButton());
    fireEvent.click(saveButton());
    await screen.findByRole("alert");
    expect(values(2)).toEqual(["59,90", "59,90"]);
    expect(copiedRegion()).toBeUndefined();
  });

  it("drops Preço copiado when another read of the variants puts other prices in the fields", () => {
    const section = (configuration: ProductVariantConfigurationReadModel) => (
      <ProductVariantPriceSection
        configuration={configuration}
        onReload={reloaded}
        onUpdated={ignore}
        organizationId="o1"
        productId="p1"
      />
    );
    const { rerender } = render(
      section(configurationOf(1, ["59.90", "10.00"]))
    );
    fireEvent.click(copyButton());
    expect(copiedRegion()).toBeDefined();
    rerender(section(configurationOf(2, ["59.90", "80.00"])));
    expect(values(2)).toEqual(["59,90", "80,00"]);
    expect(copiedRegion()).toBeUndefined();
  });

  it("takes away what was said about the last save and about a field that the copy replaced", async () => {
    show(["59.90", null]);
    fireEvent.click(saveButton());
    await screen.findByText("Nada mudou.");
    fireEvent.click(copyButton());
    expect(screen.queryByText("Nada mudou.")).toBeNull();
    type(2, "abc");
    fireEvent.click(saveButton());
    expect(field(2).getAttribute("aria-invalid")).toBe("true");
    fireEvent.click(copyButton());
    await waitFor(() =>
      expect(field(2).getAttribute("aria-invalid")).toBeNull()
    );
    expect(values(2)).toEqual(["59,90", "59,90"]);
  });
});
