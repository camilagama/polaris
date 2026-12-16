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
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantsPanel } from "./product-variants-panel";

const getVariants = vi.hoisted(() => vi.fn());
const setVariantSku = vi.hoisted(() => vi.fn());
const setVariantListPrice = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      configureVariants: vi.fn(),
      getVariants,
      setVariantListPrice,
      setVariantSku,
    },
  },
}));

const SKU_FIELD = /SKU ·/;
const PRICE_FIELD = /Preço de tabela/;
const NO_ACCESS = /Sua conta não tem acesso/;
const RELOAD = { name: "Atualizar variantes" };
const SKU_TITLE = "SKU das variantes";
const PRICE_TITLE = "Preço de tabela das variantes";

const noop = () => undefined;
const conflict = { code: "CONFLICT", data: {}, defined: true, message: "x" };
const forbidden = { code: "FORBIDDEN", defined: true, message: "x" };

type Configuration = ProductVariantConfigurationReadModel;

function deferred<T>() {
  let resolve: (value: T) => void = noop;
  let reject: (reason: unknown) => void = noop;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

function configured(
  skus: [string, string],
  prices: [string, string],
  productVersion: number
): Configuration {
  const variant = (
    id: string,
    sku: string,
    listPrice: string,
    color: string
  ) => ({
    id,
    isDefault: false,
    listPrice,
    sku,
    values: [{ optionName: "color", optionValueName: color }],
    version: 1,
  });
  return {
    configured: true,
    options: [],
    productVersion,
    variants: [
      variant("v1", skus[0], prices[0], "Azul"),
      variant("v2", skus[1], prices[1], "Vermelho"),
    ],
  } as unknown as Configuration;
}

const saved = (configuration: Configuration) => ({
  changed: true,
  configuration,
  product: {},
});

function panel(productId = "p1") {
  return (
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantsPanel
        configurationDraft={null}
        focusVariantId={null}
        onConfigurationDraftChange={noop}
        onProductUpdated={noop}
        organizationId="o1"
        product={{ id: productId } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

const priceFields = () => screen.getAllByRole("textbox", { name: PRICE_FIELD });
const skuFields = () => screen.getAllByRole("textbox", { name: SKU_FIELD });
const reloadButtons = () => screen.queryAllByRole("button", RELOAD);
const title = (name: string) => screen.getByRole("heading", { name });

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function holdFocus(element: HTMLElement) {
  act(() => element.focus());
  fireEvent.focus(element);
}

async function openPanel() {
  getVariants.mockResolvedValueOnce(
    configured(["AZ", "VM"], ["50.00", "50.00"], 3)
  );
  const view = render(panel());
  await screen.findAllByRole("textbox", { name: SKU_FIELD });
  return view;
}

async function priceInConflictReading() {
  const view = await openPanel();
  type(priceFields()[0] as HTMLElement, "61,00");
  setVariantListPrice.mockRejectedValueOnce(conflict);
  fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
  const reload = await screen.findByRole("button", RELOAD);
  const old = deferred<Configuration>();
  getVariants.mockReturnValueOnce(old.promise);
  holdFocus(reload);
  fireEvent.click(reload);
  await waitFor(() =>
    expect(reload.getAttribute("aria-disabled")).toBe("true")
  );
  return { old, reload, view };
}

async function skuInConflictReading() {
  const view = await openPanel();
  type(skuFields()[0] as HTMLElement, "NOVO");
  setVariantSku.mockRejectedValueOnce(conflict);
  fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
  const reload = await screen.findByRole("button", RELOAD);
  const old = deferred<Configuration>();
  getVariants.mockReturnValueOnce(old.promise);
  holdFocus(reload);
  fireEvent.click(reload);
  await waitFor(() =>
    expect(reload.getAttribute("aria-disabled")).toBe("true")
  );
  return { old, reload, view };
}

async function saveSkuMeanwhile() {
  type(skuFields()[1] as HTMLElement, "OUTRO");
  setVariantSku.mockResolvedValueOnce(
    saved(configured(["AZ", "OUTRO"], ["50.00", "50.00"], 5))
  );
  fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
  await waitFor(() =>
    expect((skuFields()[1] as HTMLInputElement).value).toBe("OUTRO")
  );
  expect(setVariantSku).toHaveBeenCalledTimes(1);
}

async function savePriceMeanwhile() {
  type(priceFields()[1] as HTMLElement, "77,00");
  setVariantListPrice.mockResolvedValueOnce(
    saved(configured(["AZ", "VM"], ["50.00", "77.00"], 5))
  );
  fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
  await waitFor(() =>
    expect((priceFields()[1] as HTMLInputElement).value).toBe("77,00")
  );
  await waitFor(() => expect(setVariantListPrice).toHaveBeenCalledTimes(1));
}

afterEach(() => {
  cleanup();
  getVariants.mockReset();
  setVariantSku.mockReset();
  setVariantListPrice.mockReset();
});

describe("salvar uma seção enquanto a outra espera a leitura do conflito", () => {
  it("o aviso do preço sai quando o SKU salva, o foco vai ao título, o preço digitado fica e a leitura velha não troca a tela", async () => {
    const { old } = await priceInConflictReading();
    await saveSkuMeanwhile();

    await act(async () => {
      old.resolve(configured(["ZZ", "ZZ"], ["10.00", "10.00"], 3));
      await old.promise;
    });

    await waitFor(() => expect(reloadButtons()).toHaveLength(0));
    expect(document.activeElement).toBe(title(PRICE_TITLE));
    expect((priceFields()[0] as HTMLInputElement).value).toBe("61,00");
    expect((priceFields()[1] as HTMLInputElement).value).toBe("50,00");
    expect((skuFields()[0] as HTMLInputElement).value).toBe("AZ");
    expect((skuFields()[1] as HTMLInputElement).value).toBe("OUTRO");
    expect(getVariants).toHaveBeenCalledTimes(2);

    setVariantListPrice.mockResolvedValueOnce(
      saved(configured(["AZ", "OUTRO"], ["61.00", "50.00"], 6))
    );
    fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
    await waitFor(() => expect(setVariantListPrice).toHaveBeenCalledTimes(2));
    expect(setVariantListPrice).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 5, variantId: "v1" })
    );
  });

  it("com as seções trocadas: o aviso do SKU sai quando o preço salva, e o SKU digitado fica", async () => {
    const { old } = await skuInConflictReading();
    await savePriceMeanwhile();

    await act(async () => {
      old.resolve(configured(["ZZ", "ZZ"], ["10.00", "10.00"], 3));
      await old.promise;
    });

    await waitFor(() => expect(reloadButtons()).toHaveLength(0));
    expect(document.activeElement).toBe(title(SKU_TITLE));
    expect((skuFields()[0] as HTMLInputElement).value).toBe("NOVO");
    expect((skuFields()[1] as HTMLInputElement).value).toBe("VM");
    expect((priceFields()[1] as HTMLInputElement).value).toBe("77,00");

    setVariantSku.mockResolvedValueOnce(
      saved(configured(["NOVO", "VM"], ["50.00", "77.00"], 6))
    );
    fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
    await waitFor(() => expect(setVariantSku).toHaveBeenCalledTimes(2));
    expect(setVariantSku).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 5, variantId: "v1" })
    );
  });

  it("a leitura velha que falha depois do salvamento também tira o aviso, sem motivo na tela", async () => {
    const { old } = await priceInConflictReading();
    await saveSkuMeanwhile();

    await act(async () => {
      old.reject(forbidden);
      await old.promise.catch(noop);
    });

    await waitFor(() => expect(reloadButtons()).toHaveLength(0));
    expect(screen.queryByText(NO_ACCESS)).toBeNull();
    expect((priceFields()[0] as HTMLInputElement).value).toBe("61,00");
  });

  it("não move o foco de quem já foi para outro campo", async () => {
    const { old, reload } = await priceInConflictReading();
    const otherPrice = priceFields()[1] as HTMLElement;
    act(() => otherPrice.focus());
    fireEvent.blur(reload);
    await saveSkuMeanwhile();
    act(() => otherPrice.focus());

    await act(async () => {
      old.resolve(configured(["ZZ", "ZZ"], ["10.00", "10.00"], 3));
      await old.promise;
    });

    await waitFor(() => expect(reloadButtons()).toHaveLength(0));
    expect(document.activeElement).toBe(otherPrice);
  });

  it("trocar de produto com a leitura no ar não deixa aviso nem dados do anterior", async () => {
    const { old, view } = await priceInConflictReading();
    const next = deferred<Configuration>();
    getVariants.mockReturnValueOnce(next.promise);

    view.rerender(panel("p2"));
    await act(async () => {
      old.resolve(configured(["ZZ", "ZZ"], ["10.00", "10.00"], 3));
      await old.promise;
    });

    expect(reloadButtons()).toHaveLength(0);
    expect(screen.queryAllByRole("textbox", { name: SKU_FIELD })).toHaveLength(
      0
    );
    expect(
      screen.queryAllByRole("textbox", { name: PRICE_FIELD })
    ).toHaveLength(0);
    expect(screen.queryByText("Carregando variantes…")).not.toBeNull();

    await act(async () => {
      next.resolve(configured(["P2", "P2"], ["80.00", "80.00"], 1));
      await next.promise;
    });
    expect((priceFields()[0] as HTMLInputElement).value).toBe("80,00");
    expect(reloadButtons()).toHaveLength(0);
  });
});
