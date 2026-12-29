// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";

const world = vi.hoisted(() => ({
  entries: [] as InventoryBalanceEntryReadModel[],
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: { stock: string; variantIds?: string[] }) =>
        Promise.resolve({
          entries: world.entries.filter(
            (entry) =>
              (input.stock !== "without_stock" || entry.quantity === 0) &&
              (input.variantIds?.includes(entry.variantId) ?? true)
          ),
          nextCursor: null,
        }),
    },
    stockSettings: {
      get: () => Promise.resolve({ lowStockThreshold: null }),
    },
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SHIRT = "0199c2d0-0000-7000-8000-00000000b001";
const MUG = "0199c2d0-0000-7000-8000-00000000b002";
const CAP = "0199c2d0-0000-7000-8000-00000000b003";

const stockEntry = (
  variantId: string,
  productName: string,
  more: Partial<InventoryBalanceEntryReadModel> = {}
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
  ...more,
});

const NEVER_SHOWN = "Variante padrão";

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-04T15:00:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [stockEntry(SHIRT, "Camiseta")];
  window.history.replaceState(null, "", "/inventory");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

async function open() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <main id="conteudo" tabIndex={-1}>
        <InventoryPage />
      </main>
    </StaticOrganizationProvider>
  );
  await screen.findByRole("list", { name: "Saldos em estoque" });
}

const rows = () =>
  within(screen.getByRole("list", { name: "Saldos em estoque" })).getAllByRole(
    "listitem"
  );
/** The paragraphs of the row above its values: the name, and the support line when there is one. */
const heading = (row: HTMLElement | undefined) =>
  [...(row?.querySelectorAll("p") ?? [])].map((line) => line.textContent);
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const summaryLine = (label: string) =>
  within(screen.getByRole("region", { name: "Resumo da revisão" })).queryByText(
    label,
    { selector: "dt" }
  )?.nextElementSibling?.textContent;

const COST_LABEL = /^Custo de cada unidade/;

describe("o produto simples no Estoque", () => {
  it("sem SKU tem só o nome na linha, sem linha de apoio", async () => {
    await open();
    expect(heading(rows()[0])).toEqual(["Camiseta"]);
  });

  it("com SKU tem a linha de apoio só com o código, sem ponto solto", async () => {
    world.entries = [stockEntry(SHIRT, "Camiseta", { sku: "CAM-1" })];
    await open();
    expect(heading(rows()[0])).toEqual(["Camiseta", "SKU CAM-1"]);
  });

  it("é anunciado só pelo nome no link, no grupo e nos botões da linha", async () => {
    world.entries = [
      stockEntry(SHIRT, "Camiseta"),
      stockEntry(MUG, "Caneca", { movingAverageCost: null }),
      stockEntry(CAP, "Boné", { movingAverageCost: null, quantity: 0 }),
    ];
    await open();
    for (const name of [
      "Receber estoque de Camiseta",
      "Contar estoque de Camiseta",
      "Baixar estoque de Camiseta",
      "Informar custo de Caneca",
      "Dar entrada no estoque de Boné",
    ]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(
      screen.getByRole("link", { name: "Camiseta. Abrir o produto" })
    ).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "Movimentos de Camiseta" })
    ).toBeTruthy();
    expect(document.body.innerHTML).not.toContain(NEVER_SHOWN);
  });

  it("aparece como Produto na confirmação", async () => {
    await open();
    press("Receber estoque de Camiseta");
    type(COST_LABEL, "10,00");
    press("Revisar");
    expect(summaryLine("Produto")).toBe("Camiseta");
    expect(summaryLine("Variante")).toBeUndefined();
    expect(document.body.innerHTML).not.toContain(NEVER_SHOWN);
  });

  it("é anunciado só pelo nome no Informar custo de dentro do painel", async () => {
    world.entries = [
      stockEntry(MUG, "Caneca", { movingAverageCost: null, quantity: 3 }),
    ];
    await open();
    press("Receber estoque de Caneca");
    const panel = screen.getByRole("region", { name: "Receber estoque" });
    expect(
      within(panel).getByRole("button", { name: "Informar custo de Caneca" })
    ).toBeTruthy();
  });

  it("aparece só pelo nome no painel aberto pelo link da venda", async () => {
    window.history.replaceState(
      null,
      "",
      `/inventory?entrada=${SHIRT}&de=venda&quantidade=1`
    );
    await open();
    const panel = await screen.findByRole("region", {
      name: "Receber estoque",
    });
    expect(panel.querySelector("p")?.textContent?.replace(/\s/g, " ")).toBe(
      "Camiseta. Saldo atual: 5 · custo médio R$ 10,00"
    );
  });

  it("com opções continua com o nome da variante e o rótulo Variante", async () => {
    world.entries = [
      stockEntry(SHIRT, "Camiseta", {
        isDefaultVariant: false,
        sku: "CAM-AZ",
        values: [
          { optionName: "color", optionValueName: "Azul" },
          { optionName: "size", optionValueName: "M" },
        ],
      }),
    ];
    await open();
    expect(heading(rows()[0])).toEqual(["Camiseta", "Azul / M · SKU CAM-AZ"]);
    expect(
      screen.getByRole("link", { name: "Camiseta, Azul / M. Abrir o produto" })
    ).toBeTruthy();
    press("Receber estoque de Camiseta, Azul / M");
    type(COST_LABEL, "10,00");
    press("Revisar");
    expect(summaryLine("Variante")).toBe("Camiseta · Azul / M");
    expect(summaryLine("Produto")).toBeUndefined();
  });
});
