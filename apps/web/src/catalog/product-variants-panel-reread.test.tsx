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
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { withoutRetryAsk } from "../lib/retry-notice";
import {
  emptyConfigurationDraft,
  variantErrorMessage,
} from "./product-variants-model";
import { ProductVariantsPanel } from "./product-variants-panel";

const getVariants = vi.hoisted(() => vi.fn());
const configureVariants = vi.hoisted(() => vi.fn());
const setVariantSku = vi.hoisted(() => vi.fn());
const setVariantListPrice = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      configureVariants,
      getVariants,
      setVariantListPrice,
      setVariantSku,
    },
  },
}));

const SKU_FIELD = /SKU ·/;
const PRICE_FIELD = /Preço de tabela/;
const CHANGED_OR_CONFIGURED = /O produto mudou ou as variantes já foram/;
const CLEAR_SKU = /Limpar SKU/;

const noop = () => undefined;
const REREAD_REASON = withoutRetryAsk(
  variantErrorMessage(
    { code: "FORBIDDEN", defined: true, message: "x" },
    "as variantes"
  )
);

const conflict = { code: "CONFLICT", data: {}, defined: true, message: "x" };
const forbidden = { code: "FORBIDDEN", defined: true, message: "x" };

function deferred<T>() {
  let resolve: (value: T) => void = noop;
  let reject: (reason: unknown) => void = noop;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

function variant(id: string, sku: string, listPrice: string, color: string) {
  return {
    id,
    isDefault: false,
    listPrice,
    sku,
    values: [{ optionName: "color", optionValueName: color }],
    version: 1,
  };
}

function configuredWith(
  prices: [string, string],
  productVersion = 3
): ProductVariantConfigurationReadModel {
  return {
    configured: true,
    options: [],
    productVersion,
    variants: [
      variant("v1", "AZ", prices[0], "Azul"),
      variant("v2", "VM", prices[1], "Vermelho"),
    ],
  } as unknown as ProductVariantConfigurationReadModel;
}

function unconfiguredWith(
  sku: string | null,
  productVersion = 1
): ProductVariantConfigurationReadModel {
  return {
    configured: false,
    options: [],
    productId: "p1",
    productVersion,
    variants: [
      {
        id: "v0",
        isDefault: true,
        listPrice: null,
        position: null,
        sku,
        values: [],
        version: 1,
      },
    ],
  } as unknown as ProductVariantConfigurationReadModel;
}

const draft = {
  ...emptyConfigurationDraft,
  selectedOptions: ["color" as const],
  valueLines: { ...emptyConfigurationDraft.valueLines, color: "Azul" },
  variants: [{ values: { color: "Azul" } }],
};

function panel(
  productId = "p1",
  configurationDraft = null as typeof draft | null
) {
  return (
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantsPanel
        configurationDraft={configurationDraft}
        focusVariantId={null}
        onConfigurationDraftChange={noop}
        onProductUpdated={noop}
        organizationId="o1"
        product={{ id: productId } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

const sectionOf = (name: string) => screen.getByRole("region", { name });
const priceFields = () => screen.getAllByRole("textbox", { name: PRICE_FIELD });
const skuFields = () => screen.getAllByRole("textbox", { name: SKU_FIELD });
const loadedStatus = () => screen.queryByText("Carregando variantes…");

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function holdFocus(element: HTMLElement) {
  act(() => element.focus());
  fireEvent.focus(element);
}

async function showWithSkuConflict() {
  getVariants.mockResolvedValueOnce(configuredWith(["50.00", "50.00"]));
  const view = render(panel());
  await screen.findAllByRole("textbox", { name: SKU_FIELD });
  type(priceFields()[0] as HTMLElement, "61,00");
  type(priceFields()[1] as HTMLElement, "62,00");
  type(skuFields()[0] as HTMLElement, "NOVO");
  setVariantSku.mockRejectedValueOnce(conflict);
  fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
  const reload = await screen.findByRole("button", {
    name: "Atualizar variantes",
  });
  return { reload, view };
}

afterEach(() => {
  cleanup();
  getVariants.mockReset();
  configureVariants.mockReset();
  setVariantSku.mockReset();
  setVariantListPrice.mockReset();
});

describe("Atualizar variantes depois de um conflito", () => {
  it("mantém o preço digitado, mostra o salvo quando ele mudou e não troca as seções por esqueleto", async () => {
    const { reload } = await showWithSkuConflict();
    const second = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(second.promise);

    holdFocus(reload);
    fireEvent.click(reload);
    fireEvent.click(reload);

    await waitFor(() =>
      expect(reload.getAttribute("aria-disabled")).toBe("true")
    );
    expect(getVariants).toHaveBeenCalledTimes(2);
    expect(loadedStatus()).toBeNull();
    expect((priceFields()[0] as HTMLInputElement).value).toBe("61,00");
    expect(document.activeElement).toBe(reload);

    await act(async () => {
      second.resolve(configuredWith(["50.00", "70.00"], 4));
      await second.promise;
    });

    expect((priceFields()[0] as HTMLInputElement).value).toBe("61,00");
    expect((priceFields()[1] as HTMLInputElement).value).toBe("70,00");
    expect(
      screen.queryByRole("button", { name: "Atualizar variantes" })
    ).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "SKU das variantes" })
    );
  });

  it("deixa o foco no campo para onde a pessoa foi enquanto lia", async () => {
    const { reload } = await showWithSkuConflict();
    const second = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(second.promise);
    holdFocus(reload);
    fireEvent.click(reload);

    const price = priceFields()[1] as HTMLElement;
    act(() => price.focus());
    fireEvent.blur(reload);
    await act(async () => {
      second.resolve(configuredWith(["50.00", "50.00"], 4));
      await second.promise;
    });

    expect(
      screen.queryByRole("button", { name: "Atualizar variantes" })
    ).toBeNull();
    expect(document.activeElement).toBe(price);
  });

  it("se a leitura falha, o aviso de conflito fica com o motivo dentro da seção, com as variantes e o texto digitado, e o topo não avisa", async () => {
    const { reload } = await showWithSkuConflict();
    const second = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(second.promise);
    fireEvent.click(reload);
    await act(async () => {
      second.reject(forbidden);
      await second.promise.catch(noop);
    });

    const sku = sectionOf("SKU das variantes");
    expect(await within(sku).findByText(REREAD_REASON)).not.toBeNull();
    expect(
      within(sku).getByRole("button", { name: "Atualizar variantes" })
    ).not.toBeNull();
    expect(
      screen.queryByText(REREAD_REASON, { selector: "span" })
    ).not.toBeNull();
    expect(screen.getAllByText(REREAD_REASON)).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect((priceFields()[0] as HTMLInputElement).value).toBe("61,00");
    expect((skuFields()[0] as HTMLInputElement).value).toBe("NOVO");

    const third = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(third.promise);
    fireEvent.click(
      within(sku).getByRole("button", { name: "Atualizar variantes" })
    );
    await waitFor(() => expect(screen.queryByText(REREAD_REASON)).toBeNull());
    expect((priceFields()[0] as HTMLInputElement).value).toBe("61,00");
    await act(async () => {
      third.resolve(configuredWith(["50.00", "50.00"], 4));
      await third.promise;
    });
    expect(screen.queryByText(REREAD_REASON)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Atualizar variantes" })
    ).toBeNull();
    expect((priceFields()[0] as HTMLInputElement).value).toBe("61,00");
    expect((skuFields()[0] as HTMLInputElement).value).toBe("NOVO");
  });

  it("o motivo da leitura que falhou aparece na seção de preço, junto do botão tocado, e não na de SKU nem no topo", async () => {
    await showWithSkuConflict();
    setVariantListPrice.mockRejectedValueOnce(conflict);
    fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
    const price = sectionOf("Preço de tabela das variantes");
    const priceReload = await within(price).findByRole("button", {
      name: "Atualizar variantes",
    });
    getVariants.mockRejectedValueOnce(forbidden);
    fireEvent.click(priceReload);

    expect(await within(price).findByText(REREAD_REASON)).not.toBeNull();
    expect(
      within(sectionOf("SKU das variantes")).queryByText(REREAD_REASON)
    ).toBeNull();
    expect(screen.getAllByText(REREAD_REASON)).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect((priceFields()[0] as HTMLInputElement).value).toBe("61,00");
  });

  it("na segunda falha seguida o motivo some durante a leitura e volta depois dela", async () => {
    const { reload } = await showWithSkuConflict();
    getVariants.mockRejectedValueOnce(forbidden);
    fireEvent.click(reload);
    expect(await screen.findByText(REREAD_REASON)).not.toBeNull();

    const again = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(again.promise);
    holdFocus(reload);
    fireEvent.click(reload);
    await waitFor(() => expect(screen.queryByText(REREAD_REASON)).toBeNull());
    expect(reload.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(reload);

    await act(async () => {
      again.reject(forbidden);
      await again.promise.catch(noop);
    });
    expect(await screen.findByText(REREAD_REASON)).not.toBeNull();
    expect(reload.getAttribute("aria-disabled")).toBeNull();
    expect(document.activeElement).toBe(reload);
  });

  it("duas seções que pediram a mesma leitura mostram, cada uma, o motivo; o topo não avisa", async () => {
    const { reload } = await showWithSkuConflict();
    setVariantListPrice.mockRejectedValueOnce(conflict);
    fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "Atualizar variantes" })
      ).toHaveLength(2)
    );
    const [, priceReload] = screen.getAllByRole("button", {
      name: "Atualizar variantes",
    }) as [HTMLElement, HTMLElement];
    const second = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(second.promise);
    fireEvent.click(reload);
    fireEvent.click(priceReload);
    expect(getVariants).toHaveBeenCalledTimes(2);
    await act(async () => {
      second.reject(forbidden);
      await second.promise.catch(noop);
    });

    expect(
      await within(sectionOf("SKU das variantes")).findByText(REREAD_REASON)
    ).not.toBeNull();
    expect(
      within(sectionOf("Preço de tabela das variantes")).getByText(
        REREAD_REASON
      )
    ).not.toBeNull();
    expect(screen.getAllByText(REREAD_REASON)).toHaveLength(2);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
  });

  it("duas seções em conflito pedem a leitura juntas: uma só leitura, e os dois avisos saem", async () => {
    const { reload } = await showWithSkuConflict();
    setVariantListPrice.mockRejectedValueOnce(conflict);
    fireEvent.click(screen.getByRole("button", { name: "Salvar preços" }));
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "Atualizar variantes" })
      ).toHaveLength(2)
    );
    const [, priceReload] = screen.getAllByRole("button", {
      name: "Atualizar variantes",
    }) as [HTMLElement, HTMLElement];
    const second = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(second.promise);

    fireEvent.click(reload);
    fireEvent.click(priceReload);
    expect(getVariants).toHaveBeenCalledTimes(2);
    await act(async () => {
      second.resolve(configuredWith(["50.00", "50.00"], 4));
      await second.promise;
    });

    expect(
      screen.queryByRole("button", { name: "Atualizar variantes" })
    ).toBeNull();
  });
});

describe("conflito ao salvar a primeira configuração", () => {
  it("a mensagem e o que foi escolhido ficam na tela quando a releitura traz o produto ainda sem configuração", async () => {
    getVariants.mockResolvedValueOnce(unconfiguredWith(null));
    render(panel("p1", draft));
    const save = await screen.findByRole("button", {
      name: "Salvar variantes",
    });
    const second = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(second.promise);
    configureVariants.mockRejectedValueOnce(conflict);
    fireEvent.click(save);

    await screen.findByText(CHANGED_OR_CONFIGURED);
    await act(async () => {
      second.resolve(unconfiguredWith(null, 2));
      await second.promise;
    });

    expect(screen.getByText(CHANGED_OR_CONFIGURED)).not.toBeNull();
    expect(
      screen.getByRole("button", { name: "Salvar variantes" })
    ).not.toBeNull();
    expect(
      screen.getByRole("checkbox", { name: "Cor" }).getAttribute("aria-checked")
    ).toBe("true");
  });

  it("mostra as variantes configuradas quando a releitura as traz", async () => {
    getVariants.mockResolvedValueOnce(unconfiguredWith(null));
    render(panel("p1", draft));
    const save = await screen.findByRole("button", {
      name: "Salvar variantes",
    });
    getVariants.mockResolvedValueOnce(configuredWith(["50.00", "50.00"], 4));
    configureVariants.mockRejectedValueOnce(conflict);
    fireEvent.click(save);

    expect(
      await screen.findByRole("list", { name: "Variantes cadastradas" })
    ).not.toBeNull();
    expect(
      screen.queryByRole("button", { name: "Salvar variantes" })
    ).toBeNull();
  });

  it("se a releitura que o formulário pediu falha, o aviso do topo diz o motivo com o botão de tentar de novo", async () => {
    getVariants.mockResolvedValueOnce(unconfiguredWith(null));
    render(panel("p1", draft));
    const save = await screen.findByRole("button", {
      name: "Salvar variantes",
    });
    getVariants.mockRejectedValueOnce(forbidden);
    configureVariants.mockRejectedValueOnce(conflict);
    fireEvent.click(save);

    expect(await screen.findByText(REREAD_REASON)).not.toBeNull();
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).not.toBeNull();
  });

  it("o erro de limpar o SKU da variante padrão também fica", async () => {
    getVariants.mockResolvedValueOnce(unconfiguredWith("ABC"));
    render(panel("p1", draft));
    const clear = await screen.findByRole("button", { name: CLEAR_SKU });
    const second = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(second.promise);
    setVariantSku.mockRejectedValueOnce(conflict);
    fireEvent.click(clear);

    await screen.findByText(
      "O produto mudou. Atualize as variantes antes de tentar novamente."
    );
    await act(async () => {
      second.resolve(unconfiguredWith("ABC", 2));
      await second.promise;
    });

    expect(
      screen.getAllByText(
        "O produto mudou. Atualize as variantes antes de tentar novamente."
      ).length
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: CLEAR_SKU })).not.toBeNull();
  });
});

describe("Tentar novamente da primeira leitura", () => {
  it("não deixa o foco cair no corpo da página, no esqueleto nem depois da resposta", async () => {
    getVariants.mockRejectedValueOnce(forbidden);
    const { container } = render(panel());
    const retry = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    const second = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(second.promise);
    holdFocus(retry);
    fireEvent.click(retry);

    await waitFor(() => expect(loadedStatus()).not.toBeNull());
    expect(document.activeElement).not.toBe(document.body);
    expect(container.contains(document.activeElement)).toBe(true);

    await act(async () => {
      second.resolve(configuredWith(["50.00", "50.00"]));
      await second.promise;
    });
    await screen.findAllByRole("textbox", { name: SKU_FIELD });
    expect(container.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("trocar de produto", () => {
  it("não mostra as variantes do anterior enquanto o novo é lido", async () => {
    getVariants.mockResolvedValueOnce(configuredWith(["50.00", "50.00"]));
    const view = render(panel("p1"));
    await screen.findAllByRole("textbox", { name: SKU_FIELD });
    const next = deferred<ProductVariantConfigurationReadModel>();
    getVariants.mockReturnValueOnce(next.promise);

    view.rerender(panel("p2"));

    expect(screen.queryAllByRole("textbox", { name: SKU_FIELD })).toHaveLength(
      0
    );
    expect(loadedStatus()).not.toBeNull();
  });

  it("descarta a resposta atrasada do produto anterior", async () => {
    const first = deferred<ProductVariantConfigurationReadModel>();
    const next = deferred<ProductVariantConfigurationReadModel>();
    getVariants
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(next.promise);
    const view = render(panel("p1"));
    view.rerender(panel("p2"));

    await act(async () => {
      first.resolve(configuredWith(["50.00", "50.00"]));
      await first.promise;
    });
    expect(screen.queryAllByRole("textbox", { name: SKU_FIELD })).toHaveLength(
      0
    );

    await act(async () => {
      next.resolve(configuredWith(["80.00", "80.00"]));
      await next.promise;
    });
    expect((priceFields()[0] as HTMLInputElement).value).toBe("80,00");
  });
});
