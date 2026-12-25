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
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getVariants = vi.fn();
const setVariantListPrice = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      getVariants: (input: unknown) => getVariants(input),
      setVariantListPrice: (input: unknown) => setVariantListPrice(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductVariantsPanel } from "./product-variants-panel";

const VARIANT_ID = "0199c2d0-0000-7000-8000-000000000031";
const PRICE = "Preço de tabela · Variante padrão";
const SKU = "SKU · Variante padrão";

const configuration = (
  listPrice: string | null,
  productVersion = 1
): ProductVariantConfigurationReadModel =>
  ({
    configured: false,
    optionValues: [],
    productId: "p1",
    productVersion,
    variants: [
      {
        id: VARIANT_ID,
        isDefault: true,
        listPrice,
        sku: null,
        values: [],
        version: 1,
      },
    ],
  }) as unknown as ProductVariantConfigurationReadModel;

interface Read {
  answer: (value: ProductVariantConfigurationReadModel) => Promise<void>;
  fail: () => Promise<void>;
}

/** Each read stays in the air until the test answers it. */
function heldReads() {
  const reads: Read[] = [];
  getVariants.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        reads.push({
          answer: async (value) => {
            await act(async () => resolve(value));
            await settle();
          },
          fail: async () => {
            await act(async () => reject(new Error("falha")));
            await settle();
          },
        });
      })
  );
  return () => reads.at(-1) as Read;
}

/** The panel moves the focus in a timeout after the render. */
const settle = () =>
  act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 0)));

const noop = () => undefined;

function renderPanel(
  props: Partial<ComponentProps<typeof ProductVariantsPanel>> = {}
) {
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <div data-slot="dialog-content" tabIndex={-1}>
        <button aria-selected="true" role="tab" type="button">
          Variantes
        </button>
        <ProductVariantsPanel
          configurationDraft={null}
          focusPrice
          focusVariantId={null}
          onConfigurationDraftChange={noop}
          onProductUpdated={noop}
          organizationId="o1"
          product={{ id: "p1" } as ProductReadModel}
          {...props}
        />
        <button type="button">Fechar</button>
      </div>
    </StaticOrganizationProvider>
  );
}

const field = (name: string) => screen.getByRole("textbox", { name });
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  getVariants.mockReset();
  setVariantListPrice.mockReset();
});

afterEach(cleanup);

describe("o foco no preço de tabela da variante pedida", () => {
  it("vai ao campo, vazio num produto sem preço, quando as variantes chegam", async () => {
    const last = heldReads();
    renderPanel();
    act(() => screen.getByRole("tab", { name: "Variantes" }).focus());

    await last().answer(configuration(null));

    expect(document.activeElement).toBe(field(PRICE));
    expect((field(PRICE) as HTMLInputElement).value).toBe("");
  });

  it("vai ao campo quando nada tem o foco", async () => {
    const last = heldReads();
    renderPanel();

    await last().answer(configuration("50.00"));

    expect(document.activeElement).toBe(field(PRICE));
  });

  it("sem pedir o preço, o foco segue indo ao SKU", async () => {
    const last = heldReads();
    renderPanel({ focusPrice: false, focusVariantId: VARIANT_ID });

    await last().answer(configuration(null));

    expect(document.activeElement).toBe(field(SKU));
  });

  /**
   * A save brings a new configuration with the focus resting on the tab, the one place from where the field could
   * still take it.
   */
  async function saveWithTheFocusOnTheTab() {
    setVariantListPrice.mockResolvedValue({
      changed: true,
      configuration: configuration("60.00", 2),
      product: { id: "p1" },
    });
    fireEvent.change(field(PRICE), { target: { value: "60" } });
    const tab = screen.getByRole("tab", { name: "Variantes" });
    act(() => tab.focus());
    fireEvent.submit(field(PRICE).closest("form") as HTMLFormElement);
    await screen.findByText("Preço salvo.");
    await settle();
    return tab;
  }

  it("não tira o foco de quem já foi a outro controle, nem na leitura seguinte", async () => {
    const last = heldReads();
    renderPanel();
    act(() => button("Fechar").focus());

    await last().answer(configuration("50.00"));
    expect(document.activeElement).toBe(button("Fechar"));

    const tab = await saveWithTheFocusOnTheTab();
    expect(document.activeElement).toBe(tab);
  });

  it("vai ao campo uma vez só: salvar depois não o traz de volta", async () => {
    const last = heldReads();
    renderPanel();
    await last().answer(configuration("50.00"));
    expect(document.activeElement).toBe(field(PRICE));

    const tab = await saveWithTheFocusOnTheTab();
    expect(document.activeElement).toBe(tab);
  });

  it("depois de falha e Tentar novamente, vai ao campo", async () => {
    const user = userEvent.setup();
    const last = heldReads();
    renderPanel();
    act(() => screen.getByRole("tab", { name: "Variantes" }).focus());
    await last().fail();

    await user.click(button("Tentar novamente"));
    await last().answer(configuration("50.00"));

    expect(document.activeElement).toBe(field(PRICE));
  });
});
