// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

const discard = vi.hoisted(() => vi.fn());
const resubmit = vi.hoisted(() => vi.fn());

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
vi.mock("../attention", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../attention")>()),
  discardAttentionItem: discard,
  resubmitAttentionItem: resubmit,
}));

import { AttentionPage } from "./attention-page";
import { RuntimeContext } from "./runtime-context";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ORG = uuid(2);
const OTHER_ORG = uuid(4);
const NAMESPACE = uuid(3) as NamespaceKey;
const NOW = new Date("2026-11-11T15:00:00.000Z");
const SHIRT = uuid(10);
const MUG = uuid(11);
const SHIRT_PRODUCT = uuid(20);
const MUG_PRODUCT = uuid(21);
const LIST = "Itens desta venda";
const DETAILS_BUTTON = /^Detalhes de/;

const sale = (
  organizationId: string,
  commandId: string,
  items: readonly { quantity: number; variantId: string }[]
): OutboxCommand => ({
  attempts: 1,
  baseVersion: null,
  commandId,
  createdAt: "2026-11-10T20:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId,
  payload: {
    items: items.map((item) => ({ ...item })),
    occurredAt: "2026-11-10T20:00:00.000Z",
  },
  rejection: { at: "2026-11-10T21:00:00.000Z", code: "insufficient_stock" },
  seq: 1,
  status: "rejected",
  type: "sale.confirm",
});

const product = (
  id: string,
  name: string,
  deletedAt: string | null = null
) => ({
  archivedAt: null,
  deletedAt,
  id,
  name,
});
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

interface Store {
  catalog: Record<string, readonly unknown[]>;
  queue: OutboxCommand[];
  rows: (collection: string) => Promise<readonly unknown[]>;
}

const storeWith = (queue: OutboxCommand[]): Store => {
  const store: Store = {
    catalog: CATALOG,
    queue,
    rows: (collection) => Promise.resolve(store.catalog[collection] ?? []),
  };
  return store;
};

let stores = new Map<string, Store>();
let current = ORG;
let snapshot = {
  bootstrapped: true,
  counts: { pending: 0, rejected: 1, sending: 0 },
  dataVersion: 1,
  online: true,
  phase: "ready",
  reason: null,
};
const rowsAsked = vi.fn();
const listeners = new Set<() => void>();

const storeOf = (organizationId: string) => {
  const store = stores.get(organizationId);
  if (!store) {
    throw new Error("no store");
  }
  return store;
};

const contexts = new Map<string, unknown>();
const contextOf = (organizationId: string) => {
  const known = contexts.get(organizationId);
  if (known) {
    return known;
  }
  const context = {
    lease: "lease",
    organizationId,
    outbox: {
      snapshot: () =>
        Promise.resolve({ commands: storeOf(organizationId).queue }),
    } as unknown as Outbox,
    writer: {
      rows: (collection: string) => {
        rowsAsked(organizationId, collection);
        return storeOf(organizationId).rows(collection);
      },
    },
  };
  contexts.set(organizationId, context);
  return context;
};

const runtime = {
  context: () => contextOf(current),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  syncNow: () => Promise.resolve(),
};

const publish = (next: Partial<typeof snapshot>) =>
  act(() => {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) {
      listener();
    }
  });

function Page() {
  useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
  return <AttentionPage />;
}

function tree(organizationId: string) {
  return (
    <RuntimeContext.Provider value={runtime as never}>
      <StaticOrganizationProvider
        organization={{
          id: organizationId,
          name: "Loja do teste",
          role: "owner" as const,
          timezone: "America/Sao_Paulo",
        }}
      >
        <Page />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
}

const cards = () =>
  Array.from(document.querySelectorAll<HTMLElement>("li[data-cause]"));
const lists = () => screen.queryAllByRole("list", { name: LIST });
const linesOf = () =>
  lists().map((list) =>
    Array.from(list.querySelectorAll("li")).map((line) => line.textContent)
  );
const buttonsOfCard = () =>
  Array.from(cards()[0]?.querySelectorAll("button") ?? []).map(
    (button) => button.textContent
  );
const settle = () =>
  act(async () => {
    await new Promise((done) => setImmediate(done));
  });

const TWO_ITEMS = [
  { quantity: 2, variantId: SHIRT },
  { quantity: 1, variantId: MUG },
];

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  current = ORG;
  stores = new Map([[ORG, storeWith([sale(ORG, uuid(500), TWO_ITEMS)])]]);
  contexts.clear();
  snapshot = {
    bootstrapped: true,
    counts: { pending: 0, rejected: 1, sending: 0 },
    dataVersion: 1,
    online: true,
    phase: "ready",
    reason: null,
  };
});

afterEach(() => {
  cleanup();
  listeners.clear();
  vi.useRealTimers();
  rowsAsked.mockReset();
  discard.mockReset();
  resubmit.mockReset();
});

describe("Pendências: os itens da venda recusada", () => {
  it("lista cada item com o nome do catálogo do aparelho, entre o texto e Detalhes", async () => {
    render(tree(ORG));

    await waitFor(() =>
      expect(linesOf()).toEqual([["2 × Camiseta · Azul / M", "1 × Caneca"]])
    );
    const [card] = cards();
    const [list] = lists();
    const detail = screen.getByText("O estoque do Polaris não cobre", {
      exact: false,
    });
    const details = screen.getByRole("button", { name: DETAILS_BUTTON });
    expect(card?.contains(list ?? null)).toBe(true);
    expect(detail.nextElementSibling).toBe(list);
    expect(list?.compareDocumentPosition(details) ?? 0).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it("usa a frase de reserva para o produto que saiu do aparelho", async () => {
    storeOf(ORG).catalog = {
      ...CATALOG,
      products: [
        product(SHIRT_PRODUCT, "Camiseta", "2026-11-10T00:00:00.000Z"),
        product(MUG_PRODUCT, "Caneca"),
      ],
    };
    render(tree(ORG));

    await waitFor(() =>
      expect(linesOf()).toEqual([
        ["2 × produto que não está mais neste aparelho", "1 × Caneca"],
      ])
    );
  });

  it("mostra o cartão sem a lista quando a leitura do catálogo falha, e os botões seguem funcionando", async () => {
    storeOf(ORG).rows = () => Promise.reject(new Error("indexeddb"));
    resubmit.mockResolvedValue(undefined);
    render(tree(ORG));
    await waitFor(() => expect(rowsAsked).toHaveBeenCalled());
    await settle();

    expect(cards()).toHaveLength(1);
    expect(lists()).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(buttonsOfCard()).toEqual([
      "Detalhes",
      "Reenviar venda",
      "Descartar…",
    ]);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Reenviar venda" }));
    expect(resubmit).toHaveBeenCalledTimes(1);
  });

  it("não espera o catálogo para desenhar o cartão e os botões", async () => {
    storeOf(ORG).rows = () => new Promise(() => undefined);
    render(tree(ORG));

    await waitFor(() => expect(cards()).toHaveLength(1));
    await waitFor(() => expect(rowsAsked).toHaveBeenCalled());
    expect(lists()).toEqual([]);
    expect(buttonsOfCard()).toEqual([
      "Detalhes",
      "Reenviar venda",
      "Descartar…",
    ]);
  });

  it("não lê o catálogo sem venda recusada", async () => {
    const refusedProduct: OutboxCommand = {
      ...sale(ORG, uuid(500), []),
      payload: { name: "Caneca" },
      type: "product.create",
    };
    stores.set(ORG, storeWith([refusedProduct]));
    render(tree(ORG));

    await waitFor(() => expect(cards()).toHaveLength(1));
    await settle();

    expect(rowsAsked).not.toHaveBeenCalled();
  });

  it("relê os nomes quando o catálogo do aparelho muda", async () => {
    render(tree(ORG));
    await waitFor(() => expect(lists()).toHaveLength(1));

    storeOf(ORG).catalog = {
      ...CATALOG,
      products: [
        product(SHIRT_PRODUCT, "Camiseta lisa"),
        product(MUG_PRODUCT, "Caneca"),
      ],
    };
    publish({ dataVersion: 2 });

    await waitFor(() =>
      expect(linesOf()[0]?.[0]).toBe("2 × Camiseta lisa · Azul / M")
    );
  });

  it("não mostra o nome de outra loja quando a loja muda com a leitura em voo", async () => {
    let answerFirst: (rows: readonly unknown[]) => void = () => undefined;
    const first = storeOf(ORG);
    first.rows = (collection) =>
      collection === "products"
        ? new Promise((resolve) => {
            answerFirst = resolve;
          })
        : Promise.resolve(CATALOG[collection] ?? []);
    const second = storeWith([sale(OTHER_ORG, uuid(500), TWO_ITEMS)]);
    second.rows = () => new Promise(() => undefined);
    stores.set(OTHER_ORG, second);
    const view = render(tree(ORG));
    await waitFor(() => expect(rowsAsked).toHaveBeenCalled());

    current = OTHER_ORG;
    view.rerender(tree(OTHER_ORG));
    await waitFor(() =>
      expect(rowsAsked).toHaveBeenCalledWith(OTHER_ORG, "products")
    );
    await act(async () => {
      answerFirst(CATALOG.products ?? []);
      await new Promise((done) => setImmediate(done));
    });

    expect(cards()).toHaveLength(1);
    expect(lists()).toEqual([]);
  });

  it("não acusa produto fora do aparelho enquanto a cópia local está incompleta", async () => {
    storeOf(ORG).catalog = {};
    snapshot = { ...snapshot, bootstrapped: false };
    render(tree(ORG));

    await waitFor(() => expect(cards()).toHaveLength(1));
    await settle();
    expect(lists()).toEqual([]);

    storeOf(ORG).catalog = CATALOG;
    publish({ bootstrapped: true, dataVersion: 2 });

    await waitFor(() =>
      expect(linesOf()).toEqual([["2 × Camiseta · Azul / M", "1 × Caneca"]])
    );
  });

  it("fica com os nomes da leitura mais nova quando a antiga responde depois", async () => {
    let answerOld: (rows: readonly unknown[]) => void = () => undefined;
    const store = storeOf(ORG);
    store.rows = (collection) =>
      collection === "products"
        ? new Promise((resolve) => {
            answerOld = resolve;
          })
        : Promise.resolve(CATALOG[collection] ?? []);
    render(tree(ORG));
    await waitFor(() => expect(rowsAsked).toHaveBeenCalled());

    store.rows = (collection) =>
      Promise.resolve(store.catalog[collection] ?? []);
    store.catalog = {
      ...CATALOG,
      products: [
        product(SHIRT_PRODUCT, "Camiseta lisa"),
        product(MUG_PRODUCT, "Caneca"),
      ],
    };
    publish({ dataVersion: 2 });
    await waitFor(() =>
      expect(linesOf()[0]?.[0]).toBe("2 × Camiseta lisa · Azul / M")
    );
    await act(async () => {
      answerOld(CATALOG.products ?? []);
      await new Promise((done) => setImmediate(done));
    });

    expect(linesOf()[0]?.[0]).toBe("2 × Camiseta lisa · Azul / M");
  });

  it("não lê o catálogo de uma loja para os cartões de outra", async () => {
    stores.set(OTHER_ORG, storeWith([]));
    // the screen already asks for the new store while the runtime still holds the old one
    render(tree(OTHER_ORG));

    await waitFor(() => expect(cards()).toHaveLength(1));
    await settle();

    expect(rowsAsked).not.toHaveBeenCalled();
    expect(lists()).toEqual([]);
  });
});
