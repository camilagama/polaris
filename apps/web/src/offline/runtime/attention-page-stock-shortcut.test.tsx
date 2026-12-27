// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

vi.mock("../../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("./logout-control", () => ({
  LogoutNotices: () => null,
  useLogout: () => ({
    blocked: null,
    busy: false,
    message: null,
    start: () => undefined,
  }),
}));

import { AttentionPage } from "./attention-page";
import { RuntimeContext } from "./runtime-context";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ORG = uuid(2);
const NAMESPACE = uuid(3) as NamespaceKey;
const NOW = new Date("2026-11-11T15:00:00.000Z");
const SHIRT = uuid(10);
const MUG = uuid(11);
const SHIRT_PRODUCT = uuid(20);
const MUG_PRODUCT = uuid(21);
const ENTRY = /^Dar entrada no estoque/;
const MONEY_NAMED_ENTRY = /^Dar entrada no estoque de Vale de/;
const STOCK_LINKS = /^(Dar entrada no estoque|Ver estoque)/;

const refused = (
  type: string,
  payload: Record<string, unknown>,
  code = "insufficient_stock"
): OutboxCommand => ({
  attempts: 1,
  baseVersion: null,
  commandId: uuid(500),
  createdAt: "2026-11-10T20:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId: ORG,
  payload: payload as OutboxCommand["payload"],
  rejection: { at: "2026-11-10T21:00:00.000Z", code },
  seq: 1,
  status: "rejected",
  type,
});

const sale = (variantIds: readonly string[], code?: string) =>
  refused(
    "sale.confirm",
    {
      items: variantIds.map((variantId) => ({ quantity: 1, variantId })),
      occurredAt: "2026-11-10T20:00:00.000Z",
    },
    code
  );

const CATALOG: Record<string, readonly unknown[]> = {
  inventory: [],
  products: [
    { archivedAt: null, deletedAt: null, id: SHIRT_PRODUCT, name: "Camiseta" },
    { archivedAt: null, deletedAt: null, id: MUG_PRODUCT, name: "Caneca" },
  ],
  variants: [
    {
      id: SHIRT,
      isDefault: false,
      listPrice: null,
      productId: SHIRT_PRODUCT,
      sku: null,
      values: [{ optionValueName: "Azul" }, { optionValueName: "M" }],
    },
    {
      id: MUG,
      isDefault: true,
      listPrice: null,
      productId: MUG_PRODUCT,
      sku: null,
      values: [],
    },
  ],
};

let queue: OutboxCommand[] = [];
let rows: (collection: string) => Promise<readonly unknown[]>;

const context = {
  lease: "lease",
  organizationId: ORG,
  outbox: {
    snapshot: () => Promise.resolve({ commands: queue }),
  } as unknown as Outbox,
  writer: { rows: (collection: string) => rows(collection) },
};

let snapshot: Record<string, unknown>;
const runtime = {
  context: () => context,
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: () => () => undefined,
  syncNow: () => Promise.resolve(),
};

const renderPage = (role = "owner") => {
  snapshot = {
    bootstrapped: true,
    counts: { pending: 0, rejected: queue.length, sending: 0 },
    dataVersion: 1,
    online: true,
    phase: "ready",
    reason: null,
  };
  return render(
    <RuntimeContext.Provider value={runtime as never}>
      <StaticOrganizationProvider
        organization={{
          id: ORG,
          name: "Loja do teste",
          role: role as "owner",
          timezone: "America/Sao_Paulo",
        }}
      >
        <AttentionPage />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
};

const stockLinks = () => screen.queryAllByRole("link", { name: STOCK_LINKS });
const hrefs = () => stockLinks().map((link) => link.getAttribute("href"));
const cardDrawn = () => screen.findByRole("button", { name: "Descartar…" });

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  rows = (collection) => Promise.resolve(CATALOG[collection] ?? []);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Pendências: o atalho de estoque da venda recusada por falta de saldo", () => {
  it("leva à entrada da variante quando a venda tem uma só, sem quantidade e sem a volta à venda", async () => {
    queue = [sale([SHIRT])];
    renderPage();

    const link = await screen.findByRole("link", {
      name: "Dar entrada no estoque de Camiseta · Azul / M",
    });
    expect(link.getAttribute("href")).toBe(`/inventory?entrada=${SHIRT}`);
    expect(stockLinks()).toHaveLength(1);
  });

  it("trata duas linhas da mesma variante como uma variante só", async () => {
    queue = [sale([MUG, MUG])];
    renderPage();

    await screen.findByRole("link", {
      name: "Dar entrada no estoque de Caneca",
    });
    expect(hrefs()).toEqual([`/inventory?entrada=${MUG}`]);
  });

  it("não fala ao leitor de tela o valor escrito no nome com os valores escondidos", async () => {
    rows = (collection) =>
      Promise.resolve(
        collection === "products"
          ? [
              {
                archivedAt: null,
                deletedAt: null,
                id: MUG_PRODUCT,
                name: "Vale de R$ 50,00",
              },
            ]
          : (CATALOG[collection] ?? [])
      );
    queue = [sale([MUG])];
    renderPage();

    const link = await screen.findByRole("link", {
      name: MONEY_NAMED_ENTRY,
    });
    expect(link.textContent).toContain("50,00");

    act(() => {
      window.localStorage.setItem("polaris-valores", "escondidos");
      window.dispatchEvent(
        new StorageEvent("storage", { key: "polaris-valores" })
      );
    });

    expect(link.textContent).not.toContain("50,00");
    act(() => {
      window.localStorage.removeItem("polaris-valores");
      window.dispatchEvent(
        new StorageEvent("storage", { key: "polaris-valores" })
      );
    });
  });

  it("vem antes das ações do cartão, que ficam como estão", async () => {
    queue = [sale([SHIRT])];
    renderPage();

    const link = await screen.findByRole("link", { name: ENTRY });
    expect(
      Array.from(
        link.parentElement?.children ?? [],
        (action) => action.textContent
      )
    ).toEqual([expect.stringMatching(ENTRY), "Reenviar venda", "Descartar…"]);
  });

  it("oferece só Ver estoque quando a venda tem duas variantes", async () => {
    queue = [sale([SHIRT, MUG])];
    renderPage();

    const link = await screen.findByRole("link", { name: "Ver estoque" });
    expect(link.getAttribute("href")).toBe("/inventory");
    expect(stockLinks()).toHaveLength(1);
  });

  it("oferece Ver estoque quando o aparelho não sabe o que a venda tinha", async () => {
    queue = [refused("sale.confirm", {})];
    renderPage();

    await screen.findByRole("link", { name: "Ver estoque" });
    expect(hrefs()).toEqual(["/inventory"]);
  });

  it("dá a entrada mesmo sem o nome do produto no aparelho", async () => {
    rows = () => Promise.reject(new Error("indexeddb"));
    queue = [sale([SHIRT])];
    renderPage();

    const link = await screen.findByRole("link", {
      name: "Dar entrada no estoque",
    });
    expect(link.getAttribute("href")).toBe(`/inventory?entrada=${SHIRT}`);
  });

  it.each([[[SHIRT]], [[SHIRT, MUG]]])(
    "não oferece o atalho a quem não pode ajustar o estoque",
    async (variantIds) => {
      queue = [sale(variantIds)];
      renderPage("member");

      await cardDrawn();
      await waitFor(() =>
        expect(
          screen.queryByRole("list", { name: "Itens desta venda" })
        ).not.toBeNull()
      );
      expect(stockLinks()).toEqual([]);
    }
  );

  it.each([
    "sale_product_unavailable",
    "payment_profile_changed",
    "sale_occurred_too_old",
    "invalid_payload",
  ])("não oferece o atalho na venda recusada por %s", async (code) => {
    queue = [sale([SHIRT], code)];
    renderPage();

    await cardDrawn();
    expect(stockLinks()).toEqual([]);
  });

  it("não oferece o atalho na baixa recusada por falta de estoque", async () => {
    queue = [refused("stock.write_off", { quantity: 3, variantId: SHIRT })];
    renderPage();

    await cardDrawn();
    expect(stockLinks()).toEqual([]);
  });
});
