// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";

/** The page with its own hooks and panel: only the server, the device and the connection are stood in for. */
const world = vi.hoisted(() => ({
  entries: [] as InventoryBalanceEntryReadModel[],
  receiveStock: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: { query?: string; variantIds?: string[] }) =>
        Promise.resolve({
          entries: world.entries.filter(
            (entry) =>
              (input.variantIds?.includes(entry.variantId) ?? true) &&
              entry.productName
                .toLowerCase()
                .includes((input.query ?? "").toLowerCase())
          ),
          nextCursor: null,
        }),
      receiveStock: world.receiveStock,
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

const SHIRT_ENTRY: InventoryBalanceEntryReadModel = {
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta",
  productStatus: "active",
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId: SHIRT,
  version: 3,
};

const recorded = {
  balance: {
    movingAverageCost: "10.000000",
    quantity: 7,
    variantId: SHIRT,
    version: 4,
  },
  movement: { createdAt: "2026-11-04T01:30:00.000Z" },
  replayed: false,
};

const QUANTITY = "Quantidade recebida";
const COST = /^Custo de cada unidade/;
const NOTHING_FOUND = "Nenhum item com “xicara”.";
/** The search is read 300 ms after the typing pauses, and a busy machine draws the whole screen slowly. */
const SLOW = { timeout: 5000 };
vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-04T01:30:00.000Z"),
    toFake: ["Date"],
  });
  world.entries = [SHIRT_ENTRY];
  window.history.replaceState(null, "", "/inventory");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  world.receiveStock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

// by text and not by role: a query by role over the whole screen takes seconds on a busy machine
const newProduct = () =>
  screen.queryByText("Cadastrar produto")?.closest("a") ?? null;
const findNewProduct = () =>
  waitFor(() => {
    const link = newProduct();
    if (!link) {
      throw new Error("no link to a new product");
    }
    return link;
  });
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (text: string) => fireEvent.click(screen.getByText(text));
const panel = () => screen.queryByRole("region", { name: "Receber estoque" });

async function searchNothing() {
  type("Buscar no estoque", "xicara");
  await screen.findByText(NOTHING_FOUND, undefined, SLOW);
}

async function mount(address: string) {
  window.history.replaceState(null, "", address);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <main id="conteudo" tabIndex={-1}>
        <InventoryPage />
      </main>
    </StaticOrganizationProvider>
  );
  await screen.findByText("Camiseta");
}

async function openInRow() {
  await mount("/inventory");
  fireEvent.click(screen.getByLabelText("Receber estoque de Camiseta"));
}

/** The panel above the list, as the link of the sale opens it. */
async function openAboveList(query = "") {
  await mount(`/inventory?entrada=${SHIRT}${query}`);
  await waitFor(() => expect(panel()).not.toBeNull());
}

function confirmReceipt() {
  type(COST, "10");
  press("Revisar");
  press("Confirmar recebimento");
}

describe.each([
  ["painel na linha", openInRow],
  ["painel acima da lista, pelo link", openAboveList],
] as const)("Estoque, busca sem resultado: %s", (_name, open) => {
  it.each([
    ["quantidade", QUANTITY, "8"],
    ["custo", COST, "12,50"],
  ])(
    "com %s alterada, fica a frase sem o botão",
    async (_field, label, value) => {
      await open();
      type(label, value);
      await searchNothing();
      expect(screen.getByLabelText<HTMLInputElement>(label).value).toBe(value);
      expect(newProduct()).toBeNull();
    }
  );

  it("sem nada digitado o botão aparece", async () => {
    await open();
    await searchNothing();
    expect(await findNewProduct()).toBeTruthy();
  });

  it("o botão volta quando o campo volta ao valor inicial", async () => {
    await open();
    type(QUANTITY, "8");
    await searchNothing();
    expect(newProduct()).toBeNull();
    type(QUANTITY, "1");
    expect(await findNewProduct()).toBeTruthy();
    expect(panel()).not.toBeNull();
  });

  it("o botão volta quando o painel fecha", async () => {
    await open();
    type(QUANTITY, "8");
    await searchNothing();
    expect(newProduct()).toBeNull();
    press("Fechar");
    expect(await findNewProduct()).toBeTruthy();
    expect(panel()).toBeNull();
  });

  it("enviando fica sem o botão, que aparece quando o envio termina", async () => {
    let answer: (value: typeof recorded) => void = () => undefined;
    world.receiveStock.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await open();
    confirmReceipt();
    await searchNothing();
    expect(world.receiveStock).toHaveBeenCalledTimes(1);
    expect(newProduct()).toBeNull();
    answer(recorded);
    await screen.findByText("Recebimento registrado.");
    expect(await findNewProduct()).toBeTruthy();
    expect(panel()).not.toBeNull();
  });

  it("com o resultado em dúvida, fica sem o botão", async () => {
    world.receiveStock.mockRejectedValue(new Error("no answer"));
    await open();
    confirmReceipt();
    await screen.findByText("Descartar esta tentativa");
    await searchNothing();
    expect(newProduct()).toBeNull();
  });

  it("o foco que estava no botão vai ao título quando ele sai", async () => {
    await open();
    type(QUANTITY, "8");
    await searchNothing();
    type(QUANTITY, "1");
    const link = await findNewProduct();
    link.focus();
    expect(document.activeElement).toBe(link);
    type(QUANTITY, "8");
    await waitFor(() => expect(newProduct()).toBeNull());
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Estoque")
    );
    expect(document.activeElement?.tagName).toBe("H1");
  });
});

describe("Estoque: o painel acima da lista", () => {
  it("com a quantidade que veio do link, nada foi digitado e o botão aparece", async () => {
    await openAboveList("&quantidade=31");
    expect(screen.getByLabelText<HTMLInputElement>(QUANTITY).value).toBe("31");
    await searchNothing();
    expect(await findNewProduct()).toBeTruthy();
  });

  it("com trabalho, não vira linha na lista que não traz a variante", async () => {
    await openAboveList();
    type(QUANTITY, "8");
    await searchNothing();
    expect(document.querySelector("[data-stock-row]")).toBeNull();
    expect(screen.getByText("0 itens")).toBeTruthy();
  });
});
