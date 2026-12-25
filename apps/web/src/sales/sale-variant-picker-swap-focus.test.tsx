// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";

const mocks = vi.hoisted(() => ({ listBalances: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: mocks.listBalances },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
    sale: { confirm: vi.fn() },
  },
}));

const { SalePage } = await import("./sale-page");

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja de teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
} as never;
const NOW = new Date("2026-11-03T15:00:00.000Z");
const PICKER = /Produto ou variante/;
const BLUE = /Azul/;
const RED = /Vermelha/;
const SWAP = /Trocar variante de/;
const NO_PRODUCT = "Cadastre um produto para vender.";
const QUANTITY_ID = /^sale-item-.+-quantity$/;

function entry(variant: number, color: string) {
  return {
    isDefaultVariant: false,
    listPrice: "59.90",
    movingAverageCost: null,
    productId: "11111111-1111-4111-8111-111111111111",
    productName: "Camiseta",
    productStatus: "active",
    quantity: 9,
    sku: null,
    updatedAt: null,
    values: [{ optionName: "color", optionValueName: color }],
    variantId: `22222222-2222-4222-8222-${String(variant).padStart(12, "0")}`,
    version: 1,
  };
}

const both = {
  entries: [entry(1, "Azul"), entry(2, "Vermelha")],
  nextCursor: null,
};

async function saleWithBlueShirt() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SalePage />
    </StaticOrganizationProvider>
  );
  await user.click(await screen.findByRole("combobox", { name: PICKER }));
  await user.click(await screen.findByRole("option", { name: BLUE }));
  await waitFor(() =>
    expect(document.activeElement?.id ?? "").toMatch(QUANTITY_ID)
  );
  return user;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.sessionStorage.clear();
  window.localStorage.clear();
  mocks.listBalances.mockReset();
  mocks.listBalances.mockResolvedValue(both);
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("Trocar a variante de um item da venda", { timeout: 30_000 }, () => {
  it("depois de escolher outra, o foco fica na Quantidade e não volta ao botão Trocar", async () => {
    const user = await saleWithBlueShirt();
    await user.click(screen.getByRole("button", { name: SWAP }));
    await user.click(await screen.findByRole("option", { name: RED }));
    const swap = await screen.findByRole("button", { name: SWAP });
    // the focus moves of the pick are zero-delay timers: a later one of the same delay runs after all of them
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(document.activeElement).not.toBe(swap);
    expect(document.activeElement?.id ?? "").toMatch(QUANTITY_ID);
  });

  it("sem mais nada para vender, Esc desiste da troca e devolve o foco ao botão Trocar", async () => {
    const user = await saleWithBlueShirt();
    mocks.listBalances.mockResolvedValue({ entries: [], nextCursor: null });
    await user.click(screen.getByRole("button", { name: SWAP }));
    await screen.findByText(NO_PRODUCT);
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: SWAP })
      )
    );
  });
});
