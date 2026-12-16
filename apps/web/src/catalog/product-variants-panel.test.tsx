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

const COULD_NOT_LOAD = /Não foi possível carregar/;
const SAVE_WORD = /salvar/;
const RETRY_ASK = /Tente novamente/;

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

describe("a frase de espera longa das variantes", () => {
  const PHRASE = "Demorando mais que o normal…";

  function renderPanel() {
    return render(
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
  }

  function reservedLine(status: HTMLElement) {
    const line = status.querySelector(":scope > p");
    expect(line).not.toBeNull();
    return line as HTMLElement;
  }

  it("reserva a linha vazia, sem papel próprio, e só diz a frase depois de 3 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      getVariants.mockReturnValue(new Promise(() => undefined));
      renderPanel();
      const status = screen.getByRole("status");
      const line = reservedLine(status);
      expect(line.className).toContain("min-h-4.5");
      expect(line.className).toContain("text-support");
      expect(line.textContent).toBe("");
      expect(status.textContent).toBe("Carregando variantes…");

      await act(() => vi.advanceTimersByTimeAsync(2999));
      expect(line.textContent).toBe("");

      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(line.textContent).toBe(PHRASE);
      expect(screen.getAllByRole("status")).toHaveLength(1);
      expect(within(status).getByText("Carregando variantes…").className).toBe(
        "sr-only"
      );
      expect(within(line).queryByRole("status")).toBeNull();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("tira a frase quando a leitura termina com sucesso", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let resolve: (value: unknown) => void = noop;
      getVariants.mockReturnValue(
        new Promise((done) => {
          resolve = done;
        })
      );
      renderPanel();
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByText(PHRASE)).not.toBeNull();

      await act(async () => {
        resolve(configured);
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(screen.queryByText(PHRASE)).toBeNull();
      expect(screen.queryByText("Carregando variantes…")).toBeNull();
      expect(
        screen.getByRole("list", { name: "Variantes cadastradas" })
      ).not.toBeNull();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("tira a frase quando a leitura falha, e o aviso de erro de leitura fica", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let reject: (reason: unknown) => void = noop;
      getVariants.mockReturnValue(
        new Promise((_, fail) => {
          reject = fail;
        })
      );
      renderPanel();
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByText(PHRASE)).not.toBeNull();

      await act(async () => {
        reject(new Error("recusada"));
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(screen.queryByText(PHRASE)).toBeNull();
      expect(
        screen.getByRole("button", { name: "Tentar novamente" })
      ).not.toBeNull();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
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

describe("a leitura das variantes que falha de vez", () => {
  it("diz que não carregou, uma vez, sem falar em salvar e sem repetir o pedido na frase", async () => {
    getVariants.mockRejectedValue(new Error("falha sem código"));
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

    expect(
      await screen.findByText("Não foi possível carregar as variantes.")
    ).not.toBeNull();
    expect(screen.getAllByText(COULD_NOT_LOAD)).toHaveLength(1);
    expect(screen.queryByText(SAVE_WORD)).toBeNull();
    expect(screen.queryByText(RETRY_ASK)).toBeNull();
    expect(
      screen.getAllByRole("button", { name: "Tentar novamente" })
    ).toHaveLength(1);
    cleanup();
  });
});
