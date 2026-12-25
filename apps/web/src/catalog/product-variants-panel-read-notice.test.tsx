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
import { ACCESS_DENIED_TEXT } from "../lib/rpc-error";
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
const RETRY = "Tentar novamente";

const conflict = { code: "CONFLICT", data: {}, defined: true, message: "x" };
const forbidden = { code: "FORBIDDEN", defined: true, message: "x" };

const variant = (id: string, sku: string, color: string) => ({
  id,
  isDefault: false,
  listPrice: "50.00",
  sku,
  values: [{ optionName: "color", optionValueName: color }],
  version: 1,
});

const configured = {
  configured: true,
  options: [],
  productVersion: 3,
  variants: [variant("v1", "AZ", "Azul"), variant("v2", "VM", "Vermelho")],
} as unknown as ProductVariantConfigurationReadModel;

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

const noop = () => undefined;

/** A first configuration ready to save. */
const draft = {
  ...emptyConfigurationDraft,
  selectedOptions: ["color" as const],
  valueLines: { ...emptyConfigurationDraft.valueLines, color: "Azul" },
  variants: [{ values: { color: "Azul" } }],
};

function renderPanel() {
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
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
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

afterEach(() => {
  cleanup();
  configureVariants.mockReset();
  getVariants.mockReset();
  setVariantSku.mockReset();
});

describe("o aviso de que as variantes não carregaram", {
  timeout: 30_000,
}, () => {
  it("sai quando Tentar novamente traz as variantes", async () => {
    getVariants.mockRejectedValueOnce(forbidden).mockResolvedValue(configured);
    renderPanel();

    const retry = await screen.findByRole("button", { name: RETRY });
    expect(screen.getByText(ACCESS_DENIED_TEXT)).toBeTruthy();
    fireEvent.click(retry);

    await screen.findByRole("list", { name: "Variantes cadastradas" });
    expect(screen.queryByText(ACCESS_DENIED_TEXT)).toBeNull();
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
  });
});

describe("com as variantes na tela e a releitura do topo falhando", {
  timeout: 30_000,
}, () => {
  /**
   * The SKU save conflicts and its "Atualizar variantes" stays on the way; the configuration form conflicts too and
   * asks for the same read, which is then left to fail.
   */
  async function askFromSectionAndForm() {
    getVariants.mockResolvedValueOnce(unconfigured);
    renderPanel();
    fireEvent.change(await screen.findByRole("textbox", { name: SKU_FIELD }), {
      target: { value: "NOVO" },
    });
    setVariantSku.mockRejectedValueOnce(conflict);
    fireEvent.click(screen.getByRole("button", { name: "Salvar SKU" }));
    const reload = await screen.findByRole("button", {
      name: "Atualizar variantes",
    });
    let reject: (reason: unknown) => void = noop;
    getVariants.mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      })
    );
    fireEvent.click(reload);
    configureVariants.mockRejectedValueOnce(conflict);
    fireEvent.click(screen.getByRole("button", { name: "Salvar variantes" }));
    await waitFor(() => expect(configureVariants).toHaveBeenCalled());
    await act(async () => {
      reject(forbidden);
      await Promise.resolve();
    });
  }

  it("diz o motivo também no topo, com Tentar novamente", async () => {
    await askFromSectionAndForm();

    const retry = await screen.findByRole("button", { name: RETRY });
    expect(retry.closest('[data-slot="alert"]')?.textContent).toContain(
      ACCESS_DENIED_TEXT
    );
  });

  it("o botão fica ocupado enquanto a nova leitura está no ar", async () => {
    await askFromSectionAndForm();
    getVariants.mockReturnValueOnce(new Promise(noop));
    const retry = await screen.findByRole("button", { name: RETRY });

    fireEvent.click(retry);

    await waitFor(() =>
      expect(retry.getAttribute("aria-disabled")).toBe("true")
    );
  });

  it("sai quando um salvamento dá certo", async () => {
    await askFromSectionAndForm();
    await screen.findByRole("button", { name: RETRY });
    setVariantSku.mockResolvedValueOnce({
      configuration: unconfigured,
      product: { id: "p1" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Salvar SKU" }));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: RETRY })).toBeNull()
    );
  });
});
