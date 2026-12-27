// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  strip: {
    answered: true,
    listeners: new Set<() => void>(),
  },
  balances: vi.fn(),
  receive: vi.fn(),
  local: { current: null as unknown },
  rows: { current: [] as unknown[] },
  session: vi.fn(),
  threshold: { current: null as number | null },
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: api.balances, receiveStock: api.receive },
    stockSettings: {
      get: async () => ({ lowStockThreshold: api.threshold.current }),
    },
  },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    forget: () => undefined,
    lastUserId: () => "user-a",
    read: api.session,
  },
}));
// a pill taken out stays on the page while its exit runs, which never ends here
vi.mock("@/lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("./use-stock-attention", () => ({
  useStockAttention: (_organizationId: string, enabled: boolean) => {
    const answered = useSyncExternalStore(
      (onChange) => {
        api.strip.listeners.add(onChange);
        return () => api.strip.listeners.delete(onChange);
      },
      () => api.strip.answered
    );
    // as the hook: with no connection it reads nothing, and so never says it answered
    return {
      answered: (enabled && answered) || undefined,
      links: [],
      unavailable: false,
    };
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => api.local.current,
}));
vi.mock("../offline/local-stock-entries", () => ({
  filterLocalStockEntries: (
    rows: InventoryBalanceEntryReadModel[],
    filters: { query?: string }
  ) => ({
    entries: rows.filter((row) =>
      row.productName
        .toLowerCase()
        .includes((filters.query ?? "").toLowerCase())
    ),
    more: false,
  }),
  localStockEntries: (rows: InventoryBalanceEntryReadModel[]) => rows,
  readLocalCatalog: () => Promise.resolve(api.rows.current),
}));

import { navigateInApp, useAddress } from "../app-shell/address";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { InventoryPage } from "./inventory-page";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const MUG = "0199c2d0-0000-7000-8000-00000000b002";
const SEARCH = "cane";
const SEARCH_LABEL = "Buscar no estoque";
const SCROLLED = 480;
const PRODUCT_LINK = /Abrir o produto$/;
const COST_LABEL = /^Custo de cada unidade/;

const mug: InventoryBalanceEntryReadModel = {
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: "10.000000",
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Caneca",
  productStatus: "active",
  quantity: 5,
  sku: null,
  updatedAt: "2026-10-09T12:00:00.000Z",
  values: [],
  variantId: MUG,
  version: 3,
};

const answerStrip = () =>
  act(() => {
    api.strip.answered = true;
    for (const listener of api.strip.listeners) {
      listener();
    }
  });

function Routes() {
  const { pathname } = useAddress();
  return pathname === "/inventory" ? <InventoryPage /> : <p>Outra tela</p>;
}

const app = () =>
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <main id="conteudo" tabIndex={-1}>
        <Routes />
      </main>
    </StaticOrganizationProvider>
  );

const search = () =>
  screen.getByRole<HTMLInputElement>("searchbox", { name: SEARCH_LABEL });
const lastRequest = () => api.balances.mock.lastCall?.[0];
const pill = (name: string) =>
  screen.queryByRole("button", { name: `Tirar o filtro ${name}` });
const rowsOnScreen = () => screen.findByRole("link", { name: PRODUCT_LINK });

async function open(address = "/inventory") {
  window.history.replaceState(null, "", address);
  const view = app();
  await rowsOnScreen();
  return view;
}

/** The click is let through React and then stopped: the environment would try to load the other page. */
function click(element: HTMLElement, keys: { ctrlKey?: boolean } = {}) {
  const stop = (event: Event) => event.preventDefault();
  window.addEventListener("click", stop);
  fireEvent.click(element, keys);
  window.removeEventListener("click", stop);
}

/** The name of the row is a plain link: the other page is loaded, and nothing of this one stays. */
async function leaveByTheProduct() {
  click(await rowsOnScreen());
  window.history.pushState(null, "", "/products?produto=1");
  cleanup();
  window.scrollTo(0, 0);
}

async function stepBack() {
  const stepped = new Promise((done) =>
    window.addEventListener("popstate", done, { once: true })
  );
  window.history.back();
  await stepped;
  return app();
}

async function typeSearch(text: string) {
  await userEvent.setup().type(search(), text);
  await waitFor(() => expect(lastRequest()).toMatchObject({ query: text }));
}

const removePill = async (name: string) => {
  fireEvent.click(pill(name) as HTMLElement);
  await waitFor(() => expect(pill(name)).toBeNull());
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/inventory");
  window.scrollTo(0, 0);
  api.local.current = null;
  api.strip.answered = true;
  api.rows.current = [mug];
  api.threshold.current = null;
  api.balances
    .mockReset()
    .mockResolvedValue({ entries: [mug], nextCursor: null });
  api.session.mockReset().mockResolvedValue({
    body: { user: { email: "a@b.c", id: "user-a" } },
    status: 200,
  });
});

afterEach(() => {
  cleanup();
});

describe("Estoque: voltar traz a lista como estava", () => {
  it("abrir o produto pela linha e voltar: a mesma busca, os mesmos filtros e a mesma posição", async () => {
    await open("/inventory?filtro=sem-custo&arquivados=1");
    await typeSearch(SEARCH);
    window.scrollTo(0, SCROLLED);
    await leaveByTheProduct();

    await stepBack();

    await rowsOnScreen();
    expect(search().value).toBe(SEARCH);
    expect(pill("Custo desconhecido")).not.toBeNull();
    expect(pill("Arquivados incluídos")).not.toBeNull();
    expect(lastRequest()).toMatchObject({
      cost: "unknown",
      productStatus: "all",
      query: SEARCH,
    });
    await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
  });

  it('a posição espera a faixa "Precisa de ação", que fica acima da lista', async () => {
    await open();
    window.scrollTo(0, SCROLLED);
    await leaveByTheProduct();
    api.strip.answered = false;

    await stepBack();
    await rowsOnScreen();
    expect(window.scrollY).toBe(0);

    answerStrip();

    await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
  });

  it.each(["keydown", "pointerdown", "touchstart", "wheel"])(
    "quem age (%s) enquanto a faixa não chega não é puxado para a posição antiga",
    async (type) => {
      await open();
      window.scrollTo(0, SCROLLED);
      await leaveByTheProduct();
      api.strip.answered = false;
      await stepBack();
      await rowsOnScreen();

      fireEvent(search(), new Event(type, { bubbles: true }));
      answerStrip();

      expect(window.scrollY).toBe(0);
    }
  );

  it.each(["Com saldo", "Sem saldo"])(
    'o saldo escolhido no menu, "%s", volta',
    async (choice) => {
      await open();
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Filtrar" }));
      await user.click(await screen.findByRole("menuitem", { name: "Saldo" }));
      await user.click(await screen.findByText(choice));
      await waitFor(() => expect(pill("Saldo")).not.toBeNull());
      const chosen = lastRequest().stock;
      expect(chosen).not.toBe("all");
      await leaveByTheProduct();
      api.balances.mockClear();

      await stepBack();

      await rowsOnScreen();
      expect(pill("Saldo")).not.toBeNull();
      expect(lastRequest()).toMatchObject({ stock: chosen });
    }
  );

  it("o que a pessoa escolheu vence o do link: busca, saldo e arquivados", async () => {
    await open("/inventory?filtro=sem-saldo&busca=caneca&arquivados=1");
    await removePill("Saldo");
    await removePill("Arquivados incluídos");
    await userEvent.setup().clear(search());
    await leaveByTheProduct();

    await stepBack();

    await rowsOnScreen();
    expect(search().value).toBe("");
    expect(pill("Saldo")).toBeNull();
    expect(pill("Arquivados incluídos")).toBeNull();
    expect(lastRequest()).toMatchObject({
      productStatus: "active",
      stock: "all",
    });
    expect(lastRequest()).not.toHaveProperty("query");
  });

  it('o "Baixo" do link, desligado pela pessoa, não volta quando o limite chega de novo', async () => {
    api.threshold.current = 3;
    await open("/inventory?filtro=saldo-baixo");
    await waitFor(() => expect(lastRequest()).toMatchObject({ stock: "low" }));
    await removePill("Saldo");
    await leaveByTheProduct();
    // the device has no copy of the limit on the way back: the address alone would ask for "Baixo" again
    window.localStorage.clear();
    api.balances.mockClear();

    await stepBack();

    await rowsOnScreen();
    await waitFor(() => expect(window.localStorage.length).toBeGreaterThan(0));
    expect(pill("Saldo")).toBeNull();
    expect(api.balances.mock.calls.map(([input]) => input.stock)).not.toContain(
      "low"
    );
  });

  it("sem conexão, volta sobre a cópia do aparelho", async () => {
    api.local.current = {
      dataVersion: 1,
      online: false,
      stores: { outbox: {}, writer: {} },
    };
    await open();
    await userEvent.setup().type(search(), SEARCH);
    window.scrollTo(0, SCROLLED);
    await leaveByTheProduct();
    api.session.mockRejectedValue(new TypeError("Failed to fetch"));

    await stepBack();

    await rowsOnScreen();
    expect(search().value).toBe(SEARCH);
    expect(api.balances).not.toHaveBeenCalled();
    await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
  });

  it('"Pendências" do aviso sem conexão também guarda', async () => {
    api.local.current = {
      dataVersion: 1,
      online: false,
      stores: { outbox: {}, writer: {} },
    };
    await open();
    await userEvent.setup().type(search(), SEARCH);
    click(screen.getByRole("link", { name: "Pendências" }));
    window.history.pushState(null, "", "/attention");
    cleanup();

    await stepBack();

    await rowsOnScreen();
    expect(search().value).toBe(SEARCH);
  });

  it('"Voltar para a venda" do painel guarda a lista, e o painel não volta', async () => {
    api.receive.mockResolvedValue({
      balance: {
        movingAverageCost: "10.000000",
        quantity: 7,
        variantId: MUG,
        version: 4,
      },
      movement: { createdAt: "2026-11-04T01:30:00.000Z" },
      replayed: false,
    });
    await open(`/inventory?entrada=${MUG}&de=venda`);
    await screen.findByRole("region", { name: "Receber estoque" });
    await typeSearch(SEARCH);
    fireEvent.change(screen.getByLabelText("Quantidade recebida"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText(COST_LABEL), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmar recebimento" })
    );
    fireEvent.click(
      await screen.findByRole("link", { name: "Voltar para a venda" })
    );
    await screen.findByText("Outra tela");

    const stepped = new Promise((done) =>
      window.addEventListener("popstate", done, { once: true })
    );
    window.history.back();
    await stepped;

    await rowsOnScreen();
    expect(search().value).toBe(SEARCH);
    expect(
      screen.queryByRole("region", { name: "Receber estoque" })
    ).toBeNull();
  });

  it("pelo menu (entrada nova), abre como hoje", async () => {
    await open();
    await typeSearch(SEARCH);
    window.scrollTo(0, SCROLLED);
    await leaveByTheProduct();

    navigateInApp("/inventory");
    app();

    await rowsOnScreen();
    expect(search().value).toBe("");
    expect(window.scrollY).toBe(0);
  });

  it("o produto aberto em outra aba não guarda nada", async () => {
    await open();
    await typeSearch(SEARCH);

    click(await rowsOnScreen(), { ctrlKey: true });

    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(SEARCH);
    expect(window.history.state).toBeNull();
  });

  it("a busca não vai para o endereço nem para a entrada do navegador", async () => {
    await open();
    await typeSearch(SEARCH);
    click(await rowsOnScreen());

    expect(JSON.stringify({ ...window.sessionStorage })).toContain(SEARCH);
    expect(window.location.href).not.toContain(SEARCH);
    expect(JSON.stringify(window.history.state)).not.toContain(SEARCH);
  });

  it("volta sem nada para mostrar: a posição guardada não é aplicada depois", async () => {
    await open();
    await typeSearch(SEARCH);
    window.scrollTo(0, SCROLLED);
    await leaveByTheProduct();
    api.balances.mockResolvedValue({ entries: [], nextCursor: null });
    await stepBack();
    await screen.findByText(`Nenhuma variante com “${SEARCH}”.`);

    api.balances.mockResolvedValue({ entries: [mug], nextCursor: null });
    window.scrollTo(0, 0);
    await userEvent.setup().clear(search());
    await rowsOnScreen();

    expect(window.scrollY).toBe(0);
  });
});
