// @vitest-environment happy-dom
import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { emptyConfigurationDraft } from "./product-variants-model";
import { ProductVariantsPanel } from "./product-variants-panel";

const configureVariants = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const setVariantSku = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: { configureVariants, getVariants, setVariantSku },
  },
}));

const SKU_FIELD = /SKU ·/;
const PRICE_FIELD = /Preço de tabela/;

const conflict = { code: "CONFLICT", data: {}, defined: true, message: "x" };

const variant = (id: string, sku: string, color: string) => ({
  id,
  isDefault: false,
  listPrice: "50.00",
  sku,
  values: [{ optionName: "color", optionValueName: color }],
  version: 1,
});

const configuredWith = (firstSkuText: string, productVersion = 3) =>
  ({
    configured: true,
    options: [],
    productVersion,
    variants: [
      variant("v1", firstSkuText, "Azul"),
      variant("v2", "VM", "Vermelho"),
    ],
  }) as unknown as ProductVariantConfigurationReadModel;

const unconfigured = {
  configured: false,
  options: [],
  productId: "p1",
  productVersion: 1,
  variants: [
    {
      id: "v0",
      isDefault: true,
      listPrice: null,
      position: null,
      sku: null,
      values: [],
      version: 1,
    },
  ],
} as unknown as ProductVariantConfigurationReadModel;

const draft = {
  ...emptyConfigurationDraft,
  selectedOptions: ["color" as const],
  valueLines: { ...emptyConfigurationDraft.valueLines, color: "Azul" },
  variants: [{ values: { color: "Azul" } }],
};

const product = { id: "p1", version: 1 } as ProductReadModel;
const updated = { id: "p1", version: 2 } as ProductReadModel;
const noop = () => undefined;

function renderPanel({
  configurationDraft = null as typeof draft | null,
  focusVariantId = null as string | null,
  onProductUpdated = noop as (next: ProductReadModel) => void,
} = {}) {
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantsPanel
        configurationDraft={configurationDraft}
        focusVariantId={focusVariantId}
        onConfigurationDraftChange={noop}
        onProductUpdated={onProductUpdated}
        organizationId="o1"
        product={product}
      />
    </StaticOrganizationProvider>
  );
}

/** Lets the focus asked for a tick later happen. */
const focusTurn = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      })
  );

const skuFields = () => screen.getAllByRole("textbox", { name: SKU_FIELD });

async function typeFirstSku() {
  await screen.findAllByRole("textbox", { name: SKU_FIELD });
  fireEvent.change(skuFields()[0] as HTMLElement, {
    target: { value: "NOVO" },
  });
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

afterEach(async () => {
  await focusTurn();
  cleanup();
  configureVariants.mockReset();
  getVariants.mockReset();
  setVariantSku.mockReset();
});

describe("a variante que o endereço nomeia", { timeout: 30_000 }, () => {
  it("recebe o foco uma vez: depois de salvar, o foco fica onde a pessoa está", async () => {
    getVariants.mockResolvedValue(configuredWith("AZ"));
    let answer: (value: unknown) => void = noop;
    setVariantSku.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    renderPanel({ focusVariantId: "v2" });
    await waitFor(() => expect(document.activeElement).toBe(skuFields()[1]));
    await typeFirstSku();
    fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
    const price = screen.getAllByRole("textbox", {
      name: PRICE_FIELD,
    })[0] as HTMLElement;
    act(() => price.focus());

    await act(async () => {
      answer({ configuration: configuredWith("NOVO", 4), product: updated });
      await Promise.resolve();
    });
    await focusTurn();

    expect(document.activeElement).toBe(price);
  });
});

// `onProductUpdated` is what makes the page read the list again, so the row shows what the tab saved
describe("o que a aba Variantes muda pede a lista de novo", {
  timeout: 30_000,
}, () => {
  it("salvar o SKU", async () => {
    getVariants.mockResolvedValue(configuredWith("AZ"));
    setVariantSku.mockResolvedValue({
      configuration: configuredWith("NOVO", 4),
      product: updated,
    });
    const onProductUpdated = vi.fn();
    renderPanel({ onProductUpdated });
    await typeFirstSku();

    fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));

    await waitFor(() => expect(onProductUpdated).toHaveBeenCalledWith(updated));
  });

  it("configurar as variantes", async () => {
    getVariants.mockResolvedValue(unconfigured);
    configureVariants.mockResolvedValue({
      configuration: configuredWith("AZ", 2),
      product: updated,
    });
    const onProductUpdated = vi.fn();
    renderPanel({ configurationDraft: draft, onProductUpdated });

    fireEvent.click(
      await screen.findByRole("button", { name: "Salvar variantes" })
    );

    await waitFor(() => expect(onProductUpdated).toHaveBeenCalledWith(updated));
  });

  it("configurar e o servidor responder que o produto mudou", async () => {
    getVariants.mockResolvedValue(unconfigured);
    configureVariants.mockRejectedValue(conflict);
    const onProductUpdated = vi.fn();
    renderPanel({ configurationDraft: draft, onProductUpdated });

    fireEvent.click(
      await screen.findByRole("button", { name: "Salvar variantes" })
    );

    await waitFor(() => expect(onProductUpdated).toHaveBeenCalled());
  });

  it("tocar em Atualizar variantes depois de um conflito", async () => {
    getVariants.mockResolvedValue(configuredWith("AZ"));
    setVariantSku.mockRejectedValue(conflict);
    const onProductUpdated = vi.fn();
    renderPanel({ onProductUpdated });
    await typeFirstSku();
    fireEvent.click(screen.getByRole("button", { name: "Salvar SKUs" }));
    const reload = await screen.findByRole("button", {
      name: "Atualizar variantes",
    });
    expect(onProductUpdated).not.toHaveBeenCalled();

    fireEvent.click(reload);

    await waitFor(() => expect(onProductUpdated).toHaveBeenCalled());
  });
});
