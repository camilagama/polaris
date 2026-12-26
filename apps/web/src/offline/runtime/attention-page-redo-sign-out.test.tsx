// @vitest-environment happy-dom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import { sessionStorageOrNull } from "../../sales/sale-attempt-storage";
import { readSaleDraft } from "../../sales/sale-draft-storage";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

const listBalances = vi.hoisted(() => vi.fn());
const navigateInApp = vi.hoisted(() => vi.fn());
const startLogout = vi.hoisted(() => vi.fn());

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances } },
}));
vi.mock("../../app-shell/address", () => ({ navigateInApp }));
vi.mock("./logout-control", () => ({
  LogoutNotices: () => null,
  useLogout: () => ({
    blocked: null,
    busy: false,
    message: null,
    start: startLogout,
  }),
}));

import { AttentionPage } from "./attention-page";
import { RuntimeContext } from "./runtime-context";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ORG = uuid(2);
const MUG = uuid(10);
const NAMESPACE = uuid(3) as NamespaceKey;
const FIRST = uuid(500);
const SECOND = uuid(501);
const SAO_PAULO = "America/Sao_Paulo";
const NOW = new Date("2026-11-11T15:00:00.000Z");

/** Refused for the authorization: the card offers to redo, to sign in again and to discard. */
const refusedSale = (commandId: string, seq: number): OutboxCommand => ({
  attempts: 1,
  baseVersion: null,
  commandId,
  createdAt: "2026-11-10T20:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId: ORG,
  payload: {
    adjustments: [],
    items: [
      {
        chargedUnitPrice: "35.00",
        listedUnitPrice: "40.00",
        quantity: 1,
        variantId: MUG,
      },
    ],
    occurredAt: "2026-11-10T20:00:00.000Z",
    payment: {
      anticipationRequested: false,
      installmentPlan: null,
      installments: null,
      method: "cash",
    },
    recordedAt: "2026-11-10T20:00:00.000Z",
  },
  rejection: {
    at: "2026-11-10T21:00:00.000Z",
    code: "authorization_revoked",
  },
  seq,
  status: "rejected",
  type: "sale.confirm",
});

const balance = {
  isDefaultVariant: true,
  listPrice: "35.00",
  movingAverageCost: null,
  productId: uuid(20),
  productName: "Caneca",
  productStatus: "active",
  quantity: 10,
  sku: null,
  updatedAt: null,
  values: [],
  variantId: MUG,
  version: 1,
};

const commands = [refusedSale(FIRST, 1), refusedSale(SECOND, 2)];
const outbox = {
  snapshot: () => Promise.resolve({ commands }),
} as unknown as Outbox;
const snapshot = {
  counts: { pending: 0, rejected: 2, sending: 0 },
  online: true,
  phase: "ready",
  reason: null,
};
const runtime = {
  context: () => ({ lease: "lease", outbox }),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: () => () => undefined,
  syncNow: () => Promise.resolve(),
};

let answerBalances: () => void = () => undefined;

const buttonOf = (action: "redo_sale" | "sign-in", commandId: string) => {
  const button = document.getElementById(`attention-${action}-${commandId}`);
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`no ${action} button`);
  }
  return button;
};

async function mount() {
  render(
    <RuntimeContext.Provider value={runtime as never}>
      <StaticOrganizationProvider
        organization={{
          id: ORG,
          name: "Loja do teste",
          role: "owner" as const,
          timezone: SAO_PAULO,
        }}
      >
        <AttentionPage />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
  await waitFor(() =>
    expect(document.querySelectorAll("li[data-cause]")).toHaveLength(2)
  );
}

async function redo(commandId: string) {
  const asked = listBalances.mock.calls.length;
  act(() => buttonOf("redo_sale", commandId).click());
  await waitFor(() => expect(listBalances).toHaveBeenCalledTimes(asked + 1));
}

async function finishRedo(commandId: string) {
  await act(async () => {
    answerBalances();
    await new Promise((done) => setImmediate(done));
  });
  await waitFor(() =>
    expect(buttonOf("redo_sale", commandId).disabled).toBe(false)
  );
}

const draft = () => readSaleDraft(sessionStorageOrNull(), ORG, NOW, SAO_PAULO);

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  listBalances.mockImplementation(
    () =>
      new Promise((resolve) => {
        answerBalances = () => resolve({ entries: [balance] });
      })
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  listBalances.mockReset();
  navigateInApp.mockReset();
  startLogout.mockReset();
});

describe("Pendências: Sair e entrar de novo enquanto uma venda é refeita", () => {
  it("fica em Pendências quando o refazer termina depois do toque no outro cartão", async () => {
    await mount();
    await redo(FIRST);

    act(() => buttonOf("sign-in", SECOND).click());
    expect(startLogout).toHaveBeenCalledTimes(1);
    await finishRedo(FIRST);

    expect(draft().kind).toBe("restored");
    expect(navigateInApp).not.toHaveBeenCalled();
  });

  it("leva para Vender quando ninguém pediu para sair", async () => {
    await mount();
    await redo(FIRST);

    await finishRedo(FIRST);

    expect(navigateInApp).toHaveBeenCalledExactlyOnceWith("/sales");
  });

  it("leva para Vender no refazer pedido depois de um toque anterior em sair", async () => {
    await mount();
    act(() => buttonOf("sign-in", SECOND).click());
    await redo(FIRST);

    await finishRedo(FIRST);

    expect(navigateInApp).toHaveBeenCalledExactlyOnceWith("/sales");
  });

  it("abre em Vender a venda já preenchida quando a pessoa toca de novo em Refazer", async () => {
    await mount();
    await redo(FIRST);
    act(() => buttonOf("sign-in", SECOND).click());
    await finishRedo(FIRST);

    await act(async () => {
      buttonOf("redo_sale", FIRST).click();
      await new Promise((done) => setImmediate(done));
    });

    await waitFor(() =>
      expect(navigateInApp).toHaveBeenCalledExactlyOnceWith("/sales")
    );
  });
});
