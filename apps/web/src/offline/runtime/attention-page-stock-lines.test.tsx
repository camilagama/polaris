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
const PRODUCT_LINE = /^Produto(:| que não está)/;
const GONE_LINE = "Produto que não está mais neste aparelho.";
const DELETED_DETAIL =
  "Este produto foi excluído, então nada foi registrado. Descarte este registro.";
const MONEY = /50,00|42[.,]50|37[.,]25/;

const refused = (
  seq: number,
  type: string,
  payload: Record<string, unknown>,
  code = "insufficient_stock"
): OutboxCommand => ({
  attempts: 1,
  baseVersion: null,
  commandId: uuid(500 + seq),
  createdAt: "2026-11-10T20:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId: ORG,
  payload: payload as OutboxCommand["payload"],
  rejection: { at: "2026-11-10T21:00:00.000Z", code },
  seq,
  status: "rejected",
  type,
});

const MOVEMENTS = [
  refused(1, "stock.write_off", { quantity: 3, variantId: SHIRT }),
  refused(2, "stock.receive", {
    quantity: 3,
    unitCost: "42.50",
    variantId: MUG,
  }),
  refused(
    3,
    "stock.count",
    { physicalQuantity: 3, valuationUnitCost: "37.25", variantId: SHIRT },
    "inventory_version_conflict"
  ),
];

const product = (
  id: string,
  name: string,
  dates: { archivedAt?: string; deletedAt?: string } = {}
) => ({ archivedAt: null, deletedAt: null, id, name, ...dates });
const variant = (id: string, productId: string, options: string[]) => ({
  id,
  isDefault: options.length === 0,
  listPrice: null,
  productId,
  sku: null,
  values: options.map((optionValueName) => ({ optionValueName })),
});

const CATALOG: Record<string, readonly unknown[]> = {
  inventory: [],
  products: [
    product(SHIRT_PRODUCT, "Camiseta"),
    product(MUG_PRODUCT, "Caneca"),
  ],
  variants: [
    variant(SHIRT, SHIRT_PRODUCT, ["Azul", "M"]),
    variant(MUG, MUG_PRODUCT, []),
  ],
};

let queue: OutboxCommand[] = [];
let rows: (collection: string) => Promise<readonly unknown[]>;
let bootstrapped = true;
const rowsAsked = vi.fn();

const context = {
  lease: "lease",
  organizationId: ORG,
  outbox: {
    snapshot: () => Promise.resolve({ commands: queue }),
  } as unknown as Outbox,
  writer: {
    rows: (collection: string) => {
      rowsAsked(collection);
      return rows(collection);
    },
  },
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

const renderPage = () => {
  snapshot = {
    bootstrapped,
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
          role: "owner" as const,
          timezone: "America/Sao_Paulo",
        }}
      >
        <AttentionPage />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
};

const cards = () =>
  Array.from(document.querySelectorAll<HTMLElement>("li[data-cause]"));
const productLines = () =>
  screen.queryAllByText(PRODUCT_LINE).map((line) => line.textContent);
const settle = () =>
  act(async () => {
    await new Promise((done) => setImmediate(done));
  });

// the choice is read from the storage once; a change from another tab is how the mounted page hears of it
const hideValues = (hidden: boolean) =>
  act(() => {
    if (hidden) {
      window.localStorage.setItem("polaris-valores", "escondidos");
    } else {
      window.localStorage.removeItem("polaris-valores");
    }
    window.dispatchEvent(
      new StorageEvent("storage", { key: "polaris-valores" })
    );
  });

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  queue = MOVEMENTS;
  rows = (collection) => Promise.resolve(CATALOG[collection] ?? []);
  bootstrapped = true;
});

afterEach(() => {
  // before the unmount: only a mounted page hears the change
  hideValues(false);
  cleanup();
  vi.useRealTimers();
  rowsAsked.mockReset();
});

describe("Pendências: o produto do movimento de estoque recusado", () => {
  it("diz o produto e a variação na baixa, na entrada e na contagem, entre o texto e Detalhes", async () => {
    renderPage();

    await waitFor(() =>
      expect(productLines()).toEqual([
        "Produto: Camiseta · Azul / M",
        "Produto: Caneca",
        "Produto: Camiseta · Azul / M",
      ])
    );
    const [card] = cards();
    const [line] = screen.getAllByText(PRODUCT_LINE);
    expect(card?.contains(line ?? null)).toBe(true);
    expect(line?.previousElementSibling?.textContent).toContain(
      "O estoque do Polaris é menor"
    );
    expect(line?.nextElementSibling?.textContent).toContain("Detalhes");
  });

  it("continua com o nome do produto arquivado", async () => {
    rows = (collection) =>
      Promise.resolve(
        collection === "products"
          ? [
              product(SHIRT_PRODUCT, "Camiseta", {
                archivedAt: "2026-11-10T00:00:00.000Z",
              }),
              product(MUG_PRODUCT, "Caneca"),
            ]
          : (CATALOG[collection] ?? [])
      );
    renderPage();

    await waitFor(() =>
      expect(productLines()[0]).toBe("Produto: Camiseta · Azul / M")
    );
  });

  it("diz que o produto saiu do aparelho", async () => {
    queue = [MOVEMENTS[0] as OutboxCommand];
    rows = (collection) =>
      Promise.resolve(
        collection === "products"
          ? [
              product(SHIRT_PRODUCT, "Camiseta", {
                deletedAt: "2026-11-10T00:00:00.000Z",
              }),
            ]
          : (CATALOG[collection] ?? [])
      );
    renderPage();

    await waitFor(() => expect(productLines()).toEqual([GONE_LINE]));
  });

  it.each([
    ["stock.write_off", { quantity: 3 }],
    ["stock.receive", { quantity: 3 }],
    ["stock.count", { physicalQuantity: 3 }],
  ])("manda só descartar um %s de produto excluído", async (type, payload) => {
    queue = [
      refused(1, type, { ...payload, variantId: SHIRT }, "product_deleted"),
    ];
    renderPage();

    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(screen.getByText(DELETED_DETAIL)).not.toBeNull();
    expect(document.body.textContent).not.toContain("Restaure");
    expect(screen.getByRole("button", { name: "Descartar…" })).not.toBeNull();
  });

  it("mostra o cartão sem a linha quando a leitura do catálogo falha", async () => {
    rows = () => Promise.reject(new Error("indexeddb"));
    renderPage();

    await waitFor(() => expect(rowsAsked).toHaveBeenCalled());
    await settle();

    expect(cards()).toHaveLength(3);
    expect(productLines()).toEqual([]);
  });

  it("não acusa produto fora do aparelho enquanto a cópia local está incompleta", async () => {
    bootstrapped = false;
    rows = () => Promise.resolve([]);
    renderPage();

    await waitFor(() => expect(cards()).toHaveLength(3));
    await settle();

    expect(rowsAsked).not.toHaveBeenCalled();
    expect(productLines()).toEqual([]);
  });

  it("desenha a linha só no cartão de estoque que diz a variante", async () => {
    queue = [
      refused(1, "stock.write_off", { quantity: 3, variantId: MUG }),
      refused(2, "stock.write_off", { quantity: 3 }),
      refused(3, "sale.confirm", {
        items: [{ quantity: 1, variantId: SHIRT }],
        occurredAt: "2026-11-10T20:00:00.000Z",
      }),
      refused(4, "product.create", { name: "Caneca" }, "sku_conflict"),
    ];
    renderPage();

    await waitFor(() => expect(productLines()).toEqual(["Produto: Caneca"]));
    expect(cards()).toHaveLength(4);
  });

  it.each(["stock.write_off", "stock.receive", "stock.count"])(
    "não diz que o produto foi excluído num %s de variante que o Polaris não achou",
    async (type) => {
      queue = [
        refused(
          1,
          type,
          { quantity: 3, variantId: SHIRT },
          "variant_not_found"
        ),
      ];
      renderPage();

      await waitFor(() => expect(cards()).toHaveLength(1));
      expect(screen.queryByText(DELETED_DETAIL)).toBeNull();
      expect(
        screen.getByText("Restaure-o, refaça o registro", { exact: false })
      ).not.toBeNull();
    }
  );

  it("não mostra custo nem valor do nome com os valores escondidos", async () => {
    rows = (collection) =>
      Promise.resolve(
        collection === "products"
          ? [
              product(SHIRT_PRODUCT, "Camiseta"),
              product(MUG_PRODUCT, "Vale R$ 50,00"),
            ]
          : (CATALOG[collection] ?? [])
      );
    renderPage();
    await waitFor(() => expect(productLines()).toHaveLength(3));
    hideValues(true);

    expect(document.body.innerHTML).not.toMatch(MONEY);
    expect(document.body.textContent).toContain("Produto: Vale R$ ••••");
  });
});
