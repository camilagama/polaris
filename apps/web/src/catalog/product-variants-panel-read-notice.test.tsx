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

const configureVariants = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const setVariantSku = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: { configureVariants, getVariants, setVariantSku },
  },
}));

const SKU_FIELD = /SKU ·/;
const COULD_NOT_LOAD = /Não foi possível carregar/;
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

const firstSku = () =>
  screen.getAllByRole("textbox", { name: SKU_FIELD })[0] as HTMLElement;

/** The SKU save is refused and its "Atualizar variantes" fails: the reason is said in the section. */
async function skuConflict(save: string) {
  await screen.findAllByRole("textbox", { name: SKU_FIELD });
  fireEvent.change(firstSku(), { target: { value: "NOVO" } });
  setVariantSku.mockRejectedValueOnce(conflict);
  fireEvent.click(screen.getByRole("button", { name: save }));
  return screen.findByRole("button", { name: "Atualizar variantes" });
}

afterEach(() => {
  cleanup();
  configureVariants.mockReset();
  getVariants.mockReset();
  setVariantSku.mockReset();
});

describe("o aviso de que as variantes não carregaram", () => {
  it("sai quando Tentar novamente traz as variantes", async () => {
    getVariants.mockRejectedValueOnce(forbidden).mockResolvedValue(configured);
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: RETRY }));

    await screen.findByRole("list", { name: "Variantes cadastradas" });
    expect(screen.queryByText(COULD_NOT_LOAD)).toBeNull();
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
  });
});

describe("com as variantes na tela e a releitura do topo falhando", () => {
  /** A default variant whose SKU save conflicts, then the configuration form asks for a read that fails. */
  async function showTopNotice() {
    getVariants.mockResolvedValueOnce(unconfigured);
    renderPanel();
    const reload = await skuConflict("Salvar SKU");
    let reject: (reason: unknown) => void = noop;
    getVariants.mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      })
    );
    fireEvent.click(reload);
    return {
      fail: () =>
        act(async () => {
          reject(forbidden);
          await Promise.resolve();
        }),
    };
  }

  it("um conflito ao salvar a configuração, com a seção já relendo, também diz o motivo no topo com Tentar novamente", async () => {
    const read = await showTopNotice();

    configureVariants.mockRejectedValueOnce(conflict);
    fireEvent.click(screen.getByRole("button", { name: "Salvar variantes" }));
    await waitFor(() => expect(configureVariants).toHaveBeenCalled());
    await read.fail();

    expect(await screen.findByRole("button", { name: RETRY })).toBeTruthy();
  });

  it("o botão fica ocupado enquanto a nova leitura está no ar", async () => {
    const read = await showTopNotice();
    configureVariants.mockRejectedValueOnce(conflict);
    fireEvent.click(screen.getByRole("button", { name: "Salvar variantes" }));
    await waitFor(() => expect(configureVariants).toHaveBeenCalled());
    await read.fail();
    getVariants.mockReturnValueOnce(new Promise(noop));
    const retry = await screen.findByRole("button", { name: RETRY });

    fireEvent.click(retry);

    await waitFor(() =>
      expect(retry.getAttribute("aria-disabled")).toBe("true")
    );
  });

  it("sai quando um salvamento dá certo", async () => {
    const read = await showTopNotice();
    configureVariants.mockRejectedValueOnce(conflict);
    fireEvent.click(screen.getByRole("button", { name: "Salvar variantes" }));
    await waitFor(() => expect(configureVariants).toHaveBeenCalled());
    await read.fail();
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
