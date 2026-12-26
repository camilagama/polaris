// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";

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
const SHIRT = uuid(10);
const SHIRT_PRODUCT = uuid(20);

const REFUSED_SALE: OutboxCommand = {
  attempts: 1,
  baseVersion: null,
  commandId: uuid(500),
  createdAt: "2026-11-10T20:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId: ORG,
  payload: {
    items: [{ quantity: 2, variantId: SHIRT }],
    occurredAt: "2026-11-10T20:00:00.000Z",
  },
  rejection: { at: "2026-11-10T21:00:00.000Z", code: "insufficient_stock" },
  seq: 1,
  status: "rejected",
  type: "sale.confirm",
};

const CATALOG: Record<string, readonly unknown[]> = {
  inventory: [],
  products: [
    {
      archivedAt: "2026-11-10T22:00:00.000Z",
      deletedAt: null,
      id: SHIRT_PRODUCT,
      name: "Camiseta",
    },
  ],
  variants: [
    {
      id: SHIRT,
      isDefault: false,
      listPrice: null,
      productId: SHIRT_PRODUCT,
      sku: null,
      values: [{ optionValueName: "Azul" }],
    },
  ],
};

const context = {
  lease: "lease",
  organizationId: ORG,
  outbox: { snapshot: () => Promise.resolve({ commands: [REFUSED_SALE] }) },
  writer: {
    rows: (collection: string) => Promise.resolve(CATALOG[collection] ?? []),
  },
};

const snapshot = {
  bootstrapped: true,
  counts: { pending: 0, rejected: 1, sending: 0 },
  dataVersion: 1,
  online: true,
  phase: "ready",
  reason: null,
};

const runtime = {
  context: () => context,
  getSnapshot: () => snapshot,
  namespaceKey: () => uuid(3) as NamespaceKey,
  subscribe: () => () => undefined,
};

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({
    now: new Date("2026-11-11T15:00:00.000Z"),
    toFake: ["Date"],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Pendências: venda recusada de um produto arquivado depois", () => {
  it("o cartão mostra o nome do produto", async () => {
    render(
      <RuntimeContext.Provider value={runtime as never}>
        <StaticOrganizationProvider
          organization={{
            id: ORG,
            name: "Loja do teste",
            role: "owner",
            timezone: "America/Sao_Paulo",
          }}
        >
          <AttentionPage />
        </StaticOrganizationProvider>
      </RuntimeContext.Provider>
    );

    const list = await waitFor(() =>
      screen.getByRole("list", { name: "Itens desta venda" })
    );
    expect(
      Array.from(list.querySelectorAll("li"), (line) => line.textContent)
    ).toEqual(["2 × Camiseta · Azul"]);
  });
});
