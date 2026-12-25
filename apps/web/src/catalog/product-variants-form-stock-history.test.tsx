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
import { emptyConfigurationDraft } from "./product-variants-model";
import { ProductVariantsPanel } from "./product-variants-panel";

const getVariants = vi.hoisted(() => vi.fn());
const configureVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      configureVariants,
      getVariants,
      setVariantListPrice: vi.fn(),
      setVariantSku: vi.fn(),
    },
  },
}));

const STOCK_HISTORY =
  "Este produto já teve estoque, por isso não aceita variantes. Cadastre outro sem preencher “Quantos você tem agora” e crie as variantes nele. Depois zere o estoque deste e arquive.";
const CHANGED =
  "O produto mudou ou as variantes já foram configuradas. Confira as variantes e tente novamente.";
const SAVE_BUTTON = { name: "Salvar variantes" };

const conflict = (reason: string) => ({
  code: "CONFLICT",
  data: { reason },
  defined: true,
  message: "x",
});
const stockHistory = conflict("product_default_variant_stock_history_conflict");

const UNCONFIGURED = {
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

const CONFIGURED = {
  configured: true,
  options: [],
  productVersion: 2,
  variants: [
    {
      id: "v1",
      isDefault: false,
      listPrice: null,
      sku: null,
      values: [{ optionName: "color", optionValueName: "Azul" }],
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

const noop = () => undefined;

async function show() {
  const onProductUpdated = vi.fn();
  getVariants.mockResolvedValue(UNCONFIGURED);
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantsPanel
        configurationDraft={draft}
        focusVariantId={null}
        onConfigurationDraftChange={noop}
        onProductUpdated={onProductUpdated}
        organizationId="o1"
        product={{ id: "p1" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", SAVE_BUTTON);
  return { onProductUpdated };
}

async function save() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", SAVE_BUTTON));
    await Promise.resolve();
  });
}

const values = () =>
  screen.getByLabelText("Valores de Cor") as HTMLTextAreaElement;

afterEach(() => {
  cleanup();
  getVariants.mockReset();
  configureVariants.mockReset();
});

describe("salvar variantes de um produto que já teve estoque", () => {
  it("diz a frase no alerta, que o leitor de tela anuncia, e leva o foco a ele", async () => {
    await show();
    configureVariants.mockRejectedValue(stockHistory);

    await save();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(STOCK_HISTORY);
    expect(screen.queryByText(CHANGED)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(alert));
  });

  it("não lê o produto de novo: a frase e o que foi digitado ficam", async () => {
    const { onProductUpdated } = await show();
    configureVariants.mockRejectedValue(stockHistory);
    fireEvent.change(values(), { target: { value: "Azul\nPreta" } });

    await save();
    await screen.findByText(STOCK_HISTORY);

    expect(getVariants).toHaveBeenCalledTimes(1);
    expect(onProductUpdated).not.toHaveBeenCalled();
    expect(screen.getByText(STOCK_HISTORY)).toBeTruthy();
    expect(values().value).toBe("Azul\nPreta");
    expect(screen.getByRole("combobox", { name: "Cor" }).textContent).toContain(
      "Azul"
    );
  });
});

describe("as outras respostas ao salvar as variantes", () => {
  it("o conflito de verdade lê o produto de novo, com a frase de hoje", async () => {
    const { onProductUpdated } = await show();
    configureVariants.mockRejectedValue(conflict("product_version_conflict"));

    await save();
    await screen.findByText(CHANGED);

    expect(getVariants).toHaveBeenCalledTimes(2);
    expect(onProductUpdated).toHaveBeenCalledTimes(1);
  });

  it("o produto sem movimento de estoque configura as variantes", async () => {
    await show();
    configureVariants.mockResolvedValue({
      configuration: CONFIGURED,
      product: { id: "p1" },
    });

    await save();

    await screen.findByText("Variantes configuradas e salvas.");
    expect(configureVariants).toHaveBeenCalledWith({
      expectedVersion: 1,
      id: "p1",
      options: [{ name: "color", values: ["Azul"] }],
      organizationId: "o1",
      variants: [{ values: { color: "Azul" } }],
    });
  });
});
