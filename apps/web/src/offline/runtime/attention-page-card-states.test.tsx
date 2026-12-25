// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

const listBalances = vi.hoisted(() => vi.fn());
const discard = vi.hoisted(() => vi.fn());
const resubmit = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());
const logout = vi.hoisted(() => ({ busy: false }));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances } },
}));
vi.mock("../../app-shell/address", () => ({ navigateInApp: navigate }));
vi.mock("./logout-control", () => ({
  LogoutNotices: () => null,
  useLogout: () => ({
    blocked: null,
    busy: logout.busy,
    message: null,
    start: () => undefined,
  }),
}));
vi.mock("../attention", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../attention")>()),
  discardAttentionItem: discard,
  resubmitAttentionItem: resubmit,
}));

import { REDO_FAILED_MESSAGE, REDO_OFFLINE_MESSAGE } from "../sale-redo";
import {
  isOpenRedoDraft,
  readSaleRedos,
  startSaleRedo,
} from "../sale-redo-storage";
import { AttentionPage } from "./attention-page";
import { RuntimeContext } from "./runtime-context";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ORG = uuid(2);
const MUG = uuid(10);
const NAMESPACE = uuid(3) as NamespaceKey;
const REFUSED = uuid(500);
const NOW = new Date("2026-11-11T15:00:00.000Z");
const DISCARD_FAILED = "Não foi possível descartar. Tente novamente.";
const RESUBMIT_FAILED = "Não foi possível reenviar. Tente novamente.";
const RESUBMIT_BUTTON = /Reenviar venda/;
const REDO_BUTTON = /Refazer esta venda/;
const SIGN_IN_BUTTON = /Sair e entrar de novo/;
const DISCARD_BUTTON = /^Descartar/;
const SUBSCRIPTION_LINK = { name: "Ver Assinatura" };
const GONE_FROM_CATALOG = /não está mais no catálogo/;

const refusedSale = (code: string): OutboxCommand => ({
  attempts: 1,
  baseVersion: null,
  commandId: REFUSED,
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
  rejection: { at: "2026-11-10T21:00:00.000Z", code },
  seq: 1,
  status: "rejected",
  type: "sale.confirm",
});

let queue: OutboxCommand[] = [];
const outbox = {
  snapshot: () => Promise.resolve({ commands: [...queue] }),
} as unknown as Outbox;
const snapshot = {
  counts: { pending: 0, rejected: 1, sending: 0 },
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

async function mount(code: string, role: "member" | "owner" = "owner") {
  queue = [refusedSale(code)];
  render(
    <RuntimeContext.Provider value={runtime as never}>
      <StaticOrganizationProvider
        billingSelfService
        organization={{
          id: ORG,
          name: "Loja do teste",
          role,
          timezone: "America/Sao_Paulo",
        }}
      >
        <AttentionPage />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
  await waitFor(() => expect(card()).toBeTruthy());
}

const card = () =>
  document.querySelector<HTMLElement>("li[data-cause]") as HTMLElement;

function buttonIn(name: RegExp): HTMLButtonElement {
  const found = Array.from(card().querySelectorAll("button")).find(
    (candidate) => name.test(candidate.textContent ?? "")
  );
  if (!found) {
    throw new Error(`no button ${name}`);
  }
  return found;
}

const press = (name: RegExp) => userEvent.setup().click(buttonIn(name));

async function discardAndFail() {
  discard.mockRejectedValueOnce(new Error("failed"));
  await press(DISCARD_BUTTON);
  await userEvent
    .setup()
    .click(await screen.findByRole("button", { name: "Confirmar descarte" }));
  await screen.findByText(DISCARD_FAILED);
}

const forever = () => new Promise<never>(() => undefined);

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  logout.busy = false;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  discard.mockReset();
  listBalances.mockReset();
  navigate.mockReset();
  resubmit.mockReset();
});

describe("Pendências: o aviso antigo do cartão sai quando a pessoa tenta outra vez", () => {
  it("a falha do reenvio some enquanto o novo reenvio corre", async () => {
    resubmit
      .mockRejectedValueOnce(new Error("failed"))
      .mockImplementation(forever);
    await mount("insufficient_stock");
    await press(RESUBMIT_BUTTON);
    await screen.findByText(RESUBMIT_FAILED);
    await waitFor(() => expect(buttonIn(RESUBMIT_BUTTON).disabled).toBe(false));

    await press(RESUBMIT_BUTTON);

    expect(screen.queryByText(RESUBMIT_FAILED)).toBeNull();
  });

  it("o motivo de Refazer some enquanto a nova conferência corre", async () => {
    listBalances
      .mockRejectedValueOnce(new ORPCError("FORBIDDEN"))
      .mockImplementation(forever);
    await mount("authorization_revoked");
    await press(REDO_BUTTON);
    await screen.findByText(REDO_OFFLINE_MESSAGE);
    await waitFor(() => expect(buttonIn(REDO_BUTTON).disabled).toBe(false));

    await press(REDO_BUTTON);

    expect(screen.queryByText(REDO_OFFLINE_MESSAGE)).toBeNull();
  });

  it("a falha do descarte some quando a pessoa passa a Refazer a venda", async () => {
    listBalances.mockImplementation(forever);
    await mount("authorization_revoked");
    await discardAndFail();
    await waitFor(() => expect(buttonIn(REDO_BUTTON).disabled).toBe(false));

    await press(REDO_BUTTON);

    expect(screen.queryByText(DISCARD_FAILED)).toBeNull();
  });
});

describe("Pendências: Refazer esta venda que não abre", () => {
  it("diz qual item não pode ser vendido como estava", async () => {
    listBalances.mockResolvedValue({ entries: [] });
    await mount("authorization_revoked");

    await press(REDO_BUTTON);

    await waitFor(() => expect(card().textContent).toMatch(GONE_FROM_CATALOG));
  });

  it("solta os botões do cartão para a pessoa tentar de novo", async () => {
    listBalances.mockResolvedValue({ entries: [] });
    await mount("authorization_revoked");

    await press(REDO_BUTTON);
    await waitFor(() => expect(card().textContent).toMatch(GONE_FROM_CATALOG));

    await waitFor(() => expect(buttonIn(REDO_BUTTON).disabled).toBe(false));
    expect(buttonIn(DISCARD_BUTTON).disabled).toBe(false);
  });

  it("não manda para Vender quando o navegador não guarda o rascunho", async () => {
    vi.spyOn(window, "sessionStorage", "get").mockReturnValue({
      getItem: () => null,
      key: () => null,
      length: 0,
      removeItem: () => undefined,
      setItem: () => {
        throw new Error("quota");
      },
    } as unknown as Storage);
    listBalances.mockResolvedValue({
      entries: [
        {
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
        },
      ],
    });
    await mount("authorization_revoked");

    await press(REDO_BUTTON);

    expect(await screen.findByText(REDO_FAILED_MESSAGE)).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("Pendências: descartar a recusada que estava sendo refeita", () => {
  it("o rascunho aberto em Vender deixa de ser o refazer dela", async () => {
    const startedAt = NOW.toISOString();
    startSaleRedo(window.localStorage, NAMESPACE, REFUSED, startedAt);
    // Vender shows its "you are redoing a refused sale" notice while this holds
    const redoIsOpen = () =>
      isOpenRedoDraft(readSaleRedos(window.localStorage, NAMESPACE), startedAt);
    discard.mockImplementation(() => {
      queue = [];
      return Promise.resolve();
    });
    await mount("authorization_revoked");
    expect(redoIsOpen()).toBe(true);

    await press(DISCARD_BUTTON);
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Confirmar descarte" }));
    await waitFor(() => expect(card()).toBeNull());

    expect(redoIsOpen()).toBe(false);
  });
});

describe("Pendências: o que o cartão oferece", () => {
  it("o dono chega à Assinatura pelo cartão do plano", async () => {
    await mount("entitlement_changed");

    expect(screen.getByRole("link", SUBSCRIPTION_LINK)).toBeTruthy();
  });

  it("quem não gerencia a cobrança não recebe o link da Assinatura", async () => {
    await mount("entitlement_changed", "member");

    expect(screen.queryByRole("link", SUBSCRIPTION_LINK)).toBeNull();
  });

  it("com a saída em curso, Sair e entrar de novo não aceita outro toque", async () => {
    logout.busy = true;
    await mount("session_changed");

    await act(() => Promise.resolve());

    expect(buttonIn(SIGN_IN_BUTTON).disabled).toBe(true);
  });
});
