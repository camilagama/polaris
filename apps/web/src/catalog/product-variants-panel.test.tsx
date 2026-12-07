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
import { ProductVariantsPanel } from "./product-variants-panel";
import { emptyConfigurationDraft } from "./product-variants-model";

const getVariants = vi.hoisted(() => vi.fn());
const configureVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { configureVariants, getVariants } },
}));

const noop = () => undefined;

const configured = {
  configured: true,
  options: [],
  productVersion: 3,
  variants: [
    {
      id: "v1",
      isDefault: false,
      listPrice: "50.00",
      sku: "CAM-AZ-P",
      values: [
        { optionName: "color", optionValueName: "Azul" },
        { optionName: "size", optionValueName: "P" },
      ],
      version: 1,
    },
    {
      id: "v2",
      isDefault: false,
      listPrice: "50.00",
      sku: "CAM-AZ-M",
      values: [
        { optionName: "color", optionValueName: "Azul" },
        { optionName: "size", optionValueName: "M" },
      ],
      version: 1,
    },
  ],
} as unknown as ProductVariantConfigurationReadModel;

const APPEARANCE = /(^|[\s:])(border|rounded|ring|shadow|outline|bg-)\S*/;
const EXTRA_EDGE = /(^|[\s:])(border|ring|shadow|outline)\S*/;

function renderConfiguredList() {
  getVariants.mockResolvedValue(configured);
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductVariantsPanel
        configurationDraft={null}
        focusVariantId={null}
        onConfigurationDraftChange={noop}
        onProductUpdated={noop}
        organizationId="o1"
        product={{ id: "p1" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
  return screen.findByRole("list", { name: "Variantes cadastradas" });
}

afterEach(() => {
  cleanup();
  getVariants.mockReset();
  configureVariants.mockReset();
});

describe("a lista Variantes cadastradas", () => {
  it("põe cada variante em um InsetBlock, sem caixa escrita à mão no contêiner", async () => {
    const list = await renderConfiguredList();
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    for (const item of items) {
      const block = item.firstElementChild;
      expect(block?.getAttribute("data-slot")).toBe("inset-block");
      expect(item.className).not.toMatch(APPEARANCE);
      expect(block?.className ?? "").not.toMatch(EXTRA_EDGE);
    }
    expect(list.className).not.toMatch(APPEARANCE);
  });

  it.each([
    "rounded-lg bg-muted",
    "md:rounded-md",
    "rounded-[8px]",
    "border-[1px]",
    "ring",
    "shadow-sm",
    "outline",
  ])("o controle reconhece a caixa à mão em %s", (classes) => {
    expect(`flex ${classes}`).toMatch(APPEARANCE);
  });

  it("diz cada variante pelas opções e o rótulo delas", async () => {
    const list = await renderConfiguredList();
    const items = within(list).getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("Cor: Azul · Tamanho: P");
    expect(items[1]?.textContent).toContain("Cor: Azul · Tamanho: M");
  });
});

describe("a espera das variantes", () => {
  it("desenha o esqueleto escondido e diz a frase só ao leitor de tela, num status", () => {
    getVariants.mockReturnValue(new Promise(() => undefined));
    const { container } = render(
      <StaticOrganizationProvider
        organization={{
          id: "o1",
          name: "Loja",
          role: "owner",
          timezone: "UTC",
        }}
      >
        <ProductVariantsPanel
          configurationDraft={null}
          focusVariantId={null}
          onConfigurationDraftChange={noop}
          onProductUpdated={noop}
          organizationId="o1"
          product={{ id: "p1" } as ProductReadModel}
        />
      </StaticOrganizationProvider>
    );
    const status = screen.getByRole("status");
    const phrase = within(status).getByText("Carregando variantes…");
    expect(phrase.className).toBe("sr-only");
    const shapes = container.querySelectorAll('[data-slot="skeleton"]');
    expect(shapes.length).toBeGreaterThan(0);
    expect(shapes[0]?.closest("[aria-hidden='true']")).not.toBeNull();
    expect(status.textContent).toBe("Carregando variantes…");
    const sections = container.querySelectorAll("[data-variant-shape]");
    expect(sections).toHaveLength(2);
    expect(sections[0]?.className).not.toContain("border-t");
    expect(sections[1]?.className).toContain("border-t");
    expect(sections[1]?.className).toContain("pt-4");
  });
});

describe("o foco depois de configurar as variantes", () => {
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

  it("vai ao aviso de sucesso, porque o botão Salvar variantes sai da tela com o formulário", async () => {
    getVariants.mockResolvedValue(unconfigured);
    configureVariants.mockResolvedValue({
      configuration: configured,
      product: { id: "p1" },
    });
    render(
      <StaticOrganizationProvider
        organization={{
          id: "o1",
          name: "Loja",
          role: "owner",
          timezone: "UTC",
        }}
      >
        <ProductVariantsPanel
          configurationDraft={draft}
          focusVariantId={null}
          onConfigurationDraftChange={noop}
          onProductUpdated={noop}
          organizationId="o1"
          product={{ id: "p1" } as ProductReadModel}
        />
      </StaticOrganizationProvider>
    );
    const save = await screen.findByRole("button", {
      name: "Salvar variantes",
    });
    save.focus();
    expect(document.activeElement).toBe(save);
    fireEvent.click(save);
    const notice = await screen.findByText("Variantes configuradas e salvas.");
    expect(save.isConnected).toBe(false);
    await waitFor(() =>
      expect(document.activeElement).toBe(notice.closest('[role="status"]'))
    );
  });
});

describe("a leitura das variantes que falha de passagem", () => {
  it("lê de novo sozinha e mostra a configuração, sem aviso de erro de leitura", async () => {
    vi.useFakeTimers();
    try {
      getVariants
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(configured);
      render(
        <StaticOrganizationProvider
          organization={{
            id: "o1",
            name: "Loja",
            role: "owner",
            timezone: "UTC",
          }}
        >
          <ProductVariantsPanel
            configurationDraft={null}
            focusVariantId={null}
            onConfigurationDraftChange={noop}
            onProductUpdated={noop}
            organizationId="o1"
            product={{ id: "p1" } as ProductReadModel}
          />
        </StaticOrganizationProvider>
      );
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(getVariants).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("Carregando variantes…")).not.toBeNull();

      await act(() => vi.advanceTimersByTimeAsync(2000));

      expect(getVariants).toHaveBeenCalledTimes(2);
      expect(getVariants).toHaveBeenLastCalledWith(
        { id: "p1", organizationId: "o1" },
        { signal: expect.any(AbortSignal) }
      );
      expect(
        screen.getByRole("list", { name: "Variantes cadastradas" })
      ).not.toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Tentar novamente" })
      ).toBeNull();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });
});
