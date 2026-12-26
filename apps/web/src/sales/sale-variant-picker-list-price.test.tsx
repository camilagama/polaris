// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HideValuesButton } from "@/ui/hidden-values";
import {
  filterLocalStockEntries,
  localStockEntries,
} from "../offline/local-stock-entries";
import { VariantSearch } from "./sale-variant-picker";
import { pickerOptions } from "./sale-variant-picker-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

// by label, not by role: the open list takes the rest of the page out of the accessibility tree
const hideValues = () => screen.getByLabelText("Esconder valores");
const SPOKEN_PRICE_HIDDEN = /Tabela\s+valor escondido/;
const PRICE_DIGITS = /59,90/;
const COST_WORDS = /custo|12,34/i;

function entry(
  overrides: Partial<InventoryBalanceEntryReadModel> = {}
): InventoryBalanceEntryReadModel {
  return {
    isDefaultVariant: false,
    listPrice: "59.90",
    movingAverageCost: "12.340000",
    productId: "11111111-1111-4111-8111-111111111111",
    productName: "Camiseta Polaris",
    productStatus: "active",
    quantity: 3,
    sku: "CAM-AZ-M",
    updatedAt: "2026-10-09T12:00:00.000Z",
    values: [{ optionName: "color", optionValueName: "Azul" }],
    variantId: "00000000-0000-4000-8000-000000000001",
    version: 2,
    ...overrides,
  };
}

const detailOf = (overrides: Partial<InventoryBalanceEntryReadModel>) =>
  pickerOptions([entry(overrides)])[0]?.detail;

/** The list as the sale draws it, over a search that needs no server, with the header's "Esconder valores". */
async function openList(
  localSearch: (query: string) => Promise<{
    entries: InventoryBalanceEntryReadModel[];
    more: boolean;
  }>,
  selectedVariantId?: string
) {
  render(
    <>
      <HideValuesButton />
      <VariantSearch
        autoFocus
        error={undefined}
        id="line"
        localSearch={localSearch}
        onPick={vi.fn()}
        organizationId="org-1"
        selectedVariantId={selectedVariantId}
      />
    </>
  );
  return await screen.findByRole("option", { hidden: true });
}

const listOf =
  (...entries: InventoryBalanceEntryReadModel[]) =>
  () =>
    Promise.resolve({ entries, more: false });

/** The support line of a suggestion without the nodes `left` matches: what is left to see, or to be read aloud. */
function supportLine(option: HTMLElement, left: string) {
  const line = option.querySelector(".text-support")?.cloneNode(true);
  if (!(line instanceof HTMLElement)) {
    throw new Error("the suggestion did not draw its support line");
  }
  for (const node of line.querySelectorAll(left)) {
    node.remove();
  }
  return line.textContent;
}

const seen = (option: HTMLElement) => supportLine(option, ".sr-only");
const spoken = (option: HTMLElement) =>
  supportLine(option, '[aria-hidden="true"]');

afterEach(() => {
  // the choice lives in the module for the whole page: a case that hid the values shows them again
  const button = screen.queryByLabelText("Esconder valores");
  if (button?.getAttribute("aria-pressed") === "true") {
    fireEvent.click(button);
  }
  cleanup();
});

describe("preço de tabela na linha da sugestão", () => {
  it.each([
    [
      "com saldo e com SKU",
      {},
      "Saldo 3 · Tabela\u00a0R$ 59,90 · SKU CAM-AZ-M",
    ],
    [
      "sem saldo e com SKU",
      { quantity: 0 },
      "Sem saldo · Tabela\u00a0R$ 59,90 · SKU CAM-AZ-M",
    ],
    ["com saldo e sem SKU", { sku: null }, "Saldo 3 · Tabela\u00a0R$ 59,90"],
    [
      "sem saldo e sem SKU",
      { quantity: 0, sku: null },
      "Sem saldo · Tabela\u00a0R$ 59,90",
    ],
    [
      "com preço zero cadastrado",
      { listPrice: "0.00" },
      "Saldo 3 · Tabela\u00a0R$ 0,00 · SKU CAM-AZ-M",
    ],
    [
      "com preço de milhar",
      { listPrice: "1234.50" },
      "Saldo 3 · Tabela\u00a0R$ 1.234,50 · SKU CAM-AZ-M",
    ],
  ])("diz o preço de tabela %s", async (_name, overrides, expected) => {
    expect(detailOf(overrides)).toBe(expected);
    const option = await openList(listOf(entry(overrides)));
    expect(seen(option)).toBe(expected);
    expect(spoken(option)).toBe(expected);
  });

  it.each([
    ["com SKU", {}, "Saldo 3 · SKU CAM-AZ-M"],
    ["sem SKU", { sku: null }, "Saldo 3"],
    ["sem saldo", { quantity: 0 }, "Sem saldo · SKU CAM-AZ-M"],
  ])(
    "sem preço de tabela a linha é a de sempre, %s",
    async (_name, overrides, expected) => {
      const variant = { ...overrides, listPrice: null };
      expect(detailOf(variant)).toBe(expected);
      const option = await openList(listOf(entry(variant)));
      expect(seen(option)).toBe(expected);
      expect(option.textContent).not.toContain("Tabela");
    }
  );

  it('"Esconder valores" mascara o preço na tela e para o leitor de tela', async () => {
    const option = await openList(listOf(entry()));
    fireEvent.click(hideValues());
    expect(seen(option)).toBe("Saldo 3 · Tabela\u00a0R$ •••• · SKU CAM-AZ-M");
    expect(spoken(option)).toBe(
      "Saldo 3 · Tabela\u00a0valor escondido · SKU CAM-AZ-M"
    );
    expect(option.textContent).not.toContain("59,90");
    expect(
      screen.queryByRole("option", { hidden: true, name: PRICE_DIGITS })
    ).toBeNull();
    expect(
      screen.getByRole("option", {
        hidden: true,
        name: SPOKEN_PRICE_HIDDEN,
      })
    ).toBe(option);
  });

  it("sem conexão, o preço de tabela vem da cópia do aparelho", async () => {
    const at = "2026-10-14T12:00:00.000Z";
    const productId = "11111111-1111-4111-8111-111111111111";
    const variantId = "00000000-0000-4000-8000-000000000001";
    const copy = localStockEntries({
      commands: [],
      inventory: [
        { productId, quantity: 3, updatedAt: at, variantId, version: 1 },
      ],
      products: [
        {
          archivedAt: null,
          categoryId: null,
          deletedAt: null,
          description: null,
          id: productId,
          name: "Camiseta Polaris",
          updatedAt: at,
          version: 1,
        },
      ],
      variants: [
        {
          id: variantId,
          isDefault: true,
          listPrice: "59.90",
          position: null,
          productId,
          sku: "CAM-AZ-M",
          values: [],
        },
      ],
    });
    const option = await openList((query) =>
      Promise.resolve(
        filterLocalStockEntries(copy, { productStatus: "active", query })
      )
    );
    expect(seen(option)).toBe("Saldo 3 · Tabela\u00a0R$ 59,90 · SKU CAM-AZ-M");
  });

  it("ao trocar a variante de um item, a sugestão também diz o preço", async () => {
    const variant = entry();
    const option = await openList(listOf(variant), variant.variantId);
    expect(option.getAttribute("aria-selected")).toBe("true");
    expect(seen(option)).toBe("Saldo 3 · Tabela\u00a0R$ 59,90 · SKU CAM-AZ-M");
  });

  it("o custo médio não aparece na lista, com os valores à mostra ou escondidos", async () => {
    const option = await openList(listOf(entry()));
    const assertNoCost = () => {
      expect(option.textContent?.toLowerCase()).not.toContain("custo");
      expect(option.textContent).not.toContain("12,34");
      expect(
        screen.queryByRole("option", { hidden: true, name: COST_WORDS })
      ).toBeNull();
    };
    expect(option.textContent).toContain("59,90");
    assertNoCost();
    fireEvent.click(hideValues());
    assertNoCost();
  });
});
