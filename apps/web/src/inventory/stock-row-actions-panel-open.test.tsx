// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";

const world = vi.hoisted(() => ({
  entries: [] as InventoryBalanceEntryReadModel[],
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: () =>
        Promise.resolve({ entries: world.entries, nextCursor: null }),
    },
    stockSettings: {
      get: () => Promise.resolve({ lowStockThreshold: null }),
    },
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

const stockEntry = (
  variantId: string,
  productName: string
): InventoryBalanceEntryReadModel => ({
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName,
  productStatus: "active",
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId,
  version: 3,
});

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-04T15:00:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [
    stockEntry("0199c2d0-0000-7000-8000-00000000b001", "Camiseta"),
    stockEntry("0199c2d0-0000-7000-8000-00000000b002", "Caneca"),
  ];
  window.history.replaceState(null, "", "/inventory");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

describe("um botão de linha desligado pelo painel aberto", () => {
  it.each([
    "Contar estoque de Caneca, Variante padrão",
    "Contar estoque de Camiseta, Variante padrão",
  ])(
    "acionado (%s), não troca o painel nem apaga o que foi digitado",
    async (name) => {
      render(
        <StaticOrganizationProvider
          organization={{
            id: "0199c2d0-0000-7000-8000-00000000a001",
            name: "Loja do teste",
            role: "owner",
            timezone: "America/Sao_Paulo",
          }}
        >
          <InventoryPage />
        </StaticOrganizationProvider>
      );
      await screen.findByText("Camiseta");
      press("Receber estoque de Camiseta, Variante padrão");
      fireEvent.change(screen.getByLabelText("Quantidade recebida"), {
        target: { value: "7" },
      });

      // a click is what the keyboard sends too, and the button stays reachable by it
      press(name);

      expect(
        screen.getByRole("region", { name: "Receber estoque" })
      ).toBeTruthy();
      expect(
        screen.queryByRole("region", { name: "Contar estoque" })
      ).toBeNull();
      expect(
        screen.getByLabelText<HTMLInputElement>("Quantidade recebida").value
      ).toBe("7");
    }
  );
});
