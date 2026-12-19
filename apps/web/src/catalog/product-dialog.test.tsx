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
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { dialogTexts, ProductDialog, TabLabel } from "./product-dialog";
import { emptyDraft } from "./product-form";

const getVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { getVariants } },
}));

afterEach(() => {
  cleanup();
  getVariants.mockReset();
});

const HIDDEN_ICON = /<svg[^>]*aria-hidden="true"/;

/**
 * The name of a tab of the product dialog, drawn without a browser: the mark of an error is an icon hidden from a screen
 * reader and words it reads. The name as the browser computes it ("Dados (com erro)") is proved in
 * e2e/products-screen.e2e.ts.
 */
describe("name of a tab of the product", () => {
  it("with an error: the icon is hidden and the words ' (com erro)' follow the name", () => {
    const markup = renderToStaticMarkup(<TabLabel invalid label="Dados" />);
    // what a reader reads: "Dados", the icon (hidden, no text) and " (com erro)"
    expect(markup.startsWith("Dados<svg")).toBe(true);
    expect(markup).toMatch(HIDDEN_ICON);
    expect(
      markup.endsWith('</svg><span class="sr-only"> (com erro)</span>')
    ).toBe(true);
  });

  it("without an error: only the name", () => {
    expect(
      renderToStaticMarkup(<TabLabel invalid={false} label="Dados" />)
    ).toBe("Dados");
  });
});

describe("line under the title of the product dialog", () => {
  it("says when the product was updated, since the list no longer does", () => {
    const product = {
      updatedAt: "2026-10-14T12:00:00.000Z",
    } as ProductReadModel;
    expect(dialogTexts(product, false).description).toBe(
      "Produto · atualizado em\u00a014/10/2026"
    );
  });

  it("keeps the invitation of a new product", () => {
    expect(dialogTexts(null, false).description).toBe(
      "Já pode cadastrar com estoque."
    );
  });
});

const noop = () => undefined;
const keepFocus = () => true;

const oneVariant = {
  configured: true,
  options: [],
  productId: "p1",
  productVersion: 1,
  variants: [
    {
      id: "v1",
      isDefault: false,
      listPrice: null,
      position: 1,
      sku: null,
      values: [{ optionName: "color", optionValueName: "Azul" }],
      version: 1,
    },
  ],
} as unknown as ProductVariantConfigurationReadModel;

function renderDialogOnVariants(onUnsentTabsChange: (tabs: unknown[]) => void) {
  const product = {
    id: "p1",
    name: "Camiseta",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
  } as ProductReadModel;
  return render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductDialog
        categories={[]}
        categoryRefusal={0}
        draft={emptyDraft}
        error={null}
        feedbackRef={null}
        finalFocus={keepFocus}
        focusVariantId={null}
        isOffline={false}
        isPending={false}
        notice={null}
        onCancel={noop}
        onChange={noop}
        onClosed={noop}
        onDismiss={noop}
        onProductUpdated={noop}
        onSubmit={noop}
        onTabChange={noop}
        onUnsentTabsChange={onUnsentTabsChange}
        onVariantsDraftChange={noop}
        open
        organizationId="o1"
        product={product}
        stockHref={null}
        tab="variantes"
        variantsDraft={null}
      />
    </StaticOrganizationProvider>
  );
}

describe("work not sent in a tab of the product dialog", () => {
  it("reports the tab and the label of the button that sends it, as the section names it", async () => {
    getVariants.mockResolvedValue(oneVariant);
    const reported = vi.fn();
    renderDialogOnVariants(reported);
    const price = await screen.findByLabelText("Preço de tabela · Cor: Azul");
    expect(reported).not.toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ tab: "variantes" })])
    );
    fireEvent.change(price, { target: { value: "49,90" } });
    await waitFor(() =>
      expect(reported).toHaveBeenLastCalledWith([
        { saves: ["Salvar preço"], tab: "variantes" },
      ])
    );
  });
});
