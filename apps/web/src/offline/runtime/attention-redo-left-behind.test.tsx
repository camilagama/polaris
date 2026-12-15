// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import { browserStorage } from "../../lib/current-organization-model";
import { sessionStorageOrNull } from "../../sales/sale-attempt-storage";
import { readSaleDraft, writeSaleDraft } from "../../sales/sale-draft-storage";
import { createBlankSaleForm } from "../../sales/sale-form-model";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

const listBalances = vi.hoisted(() => vi.fn());
const navigateInApp = vi.hoisted(() => vi.fn());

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
    start: () => undefined,
  }),
}));

import { REDO_BUSY_MESSAGE } from "../sale-redo";
import { readSaleRedos, startSaleRedo } from "../sale-redo-storage";
import { AttentionPage, redoSale } from "./attention-page";
import { RuntimeContext } from "./runtime-context";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ORG = uuid(2);
const OTHER_ORG = uuid(4);
const MUG = uuid(10);
const NAMESPACE = uuid(3) as NamespaceKey;
const REFUSED = uuid(500);
const SAO_PAULO = "America/Sao_Paulo";
const REDO_BUTTON = /Refazer esta venda/;
const NOW = new Date("2026-11-11T15:00:00.000Z");
const A_MINUTE_LATER = new Date(NOW.getTime() + 60_000).toISOString();

const refusedSale = (commandId: string): OutboxCommand => ({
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
        quantity: 2,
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
  rejection: { at: "2026-11-10T21:00:00.000Z", code: "authorization_revoked" },
  seq: 1,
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

const outbox = {
  snapshot: () => Promise.resolve({ commands: [refusedSale(REFUSED)] }),
} as unknown as Outbox;

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const answer = { entries: [balance] };
const transientFailure = () => new TypeError("Failed to fetch");

const otherSaleDraft = () => ({
  form: createBlankSaleForm(() => uuid(900)),
  startedAt: A_MINUTE_LATER,
  updatedAt: A_MINUTE_LATER,
});

const draftOf = () =>
  readSaleDraft(sessionStorageOrNull(), ORG, NOW, SAO_PAULO);
const redosOf = () => readSaleRedos(browserStorage(), NAMESPACE);

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  listBalances.mockReset();
  navigateInApp.mockReset();
});

describe("redoSale with the server read still on its way", () => {
  it("keeps the sale the person started meanwhile and writes no link", async () => {
    const read = deferred<typeof answer>();
    listBalances.mockReturnValue(read.promise);
    const redoing = redoSale(REFUSED, outbox, ORG, NAMESPACE, SAO_PAULO);
    await waitFor(() => expect(listBalances).toHaveBeenCalledTimes(1));
    writeSaleDraft(sessionStorageOrNull(), ORG, otherSaleDraft());
    const before = draftOf();

    read.resolve(answer);

    expect(await redoing).toEqual({ message: REDO_BUSY_MESSAGE });
    expect(draftOf()).toEqual(before);
    expect(redosOf()).toEqual([]);
  });

  it("opens Vender and writes no second draft when the draft opened meanwhile is this same sale", async () => {
    const read = deferred<typeof answer>();
    listBalances.mockReturnValue(read.promise);
    const redoing = redoSale(REFUSED, outbox, ORG, NAMESPACE, SAO_PAULO);
    await waitFor(() => expect(listBalances).toHaveBeenCalledTimes(1));
    writeSaleDraft(sessionStorageOrNull(), ORG, otherSaleDraft());
    startSaleRedo(browserStorage(), NAMESPACE, REFUSED, A_MINUTE_LATER);
    const before = draftOf();
    const redosBefore = redosOf();

    read.resolve(answer);

    expect(await redoing).toBe("opened");
    expect(draftOf()).toEqual(before);
    expect(redosOf()).toEqual(redosBefore);
    expect(redosOf()).toHaveLength(1);
  });

  it("opens Vender as before when nothing happened while the server answered", async () => {
    listBalances.mockResolvedValue(answer);

    const outcome = await redoSale(
      REFUSED,
      outbox,
      ORG,
      NAMESPACE,
      SAO_PAULO,
      () => true
    );

    expect(outcome).toBe("opened");
    expect(redosOf()).toHaveLength(1);
    expect(draftOf().kind).toBe("restored");
  });

  it("abandons the action when the screen is gone by the time the server answers", async () => {
    const read = deferred<typeof answer>();
    listBalances.mockReturnValue(read.promise);
    let current = true;
    const redoing = redoSale(
      REFUSED,
      outbox,
      ORG,
      NAMESPACE,
      SAO_PAULO,
      () => current
    );
    await waitFor(() => expect(listBalances).toHaveBeenCalledTimes(1));
    current = false;

    read.resolve(answer);

    expect(await redoing).toBe("abandoned");
    expect(draftOf().kind).toBe("none");
    expect(redosOf()).toEqual([]);
  });

  it("passes the signal of the try to the call", async () => {
    listBalances.mockResolvedValue(answer);

    await redoSale(REFUSED, outbox, ORG, NAMESPACE, SAO_PAULO, () => true);

    expect(listBalances.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("does not read again after a passing failure when the screen is gone", async () => {
    const read = deferred<typeof answer>();
    listBalances.mockReturnValue(read.promise);
    let current = true;
    const redoing = redoSale(
      REFUSED,
      outbox,
      ORG,
      NAMESPACE,
      SAO_PAULO,
      () => current
    );
    await waitFor(() => expect(listBalances).toHaveBeenCalledTimes(1));
    current = false;

    read.reject(transientFailure());

    expect(await redoing).toBe("abandoned");
    expect(listBalances).toHaveBeenCalledTimes(1);
  });

  it("does read again after the same failure while the screen stays (control)", async () => {
    vi.useFakeTimers({ now: NOW });
    listBalances
      .mockRejectedValueOnce(transientFailure())
      .mockResolvedValue(answer);

    const redoing = redoSale(
      REFUSED,
      outbox,
      ORG,
      NAMESPACE,
      SAO_PAULO,
      () => true
    );
    await vi.advanceTimersByTimeAsync(2000);

    expect(await redoing).toBe("opened");
    expect(listBalances).toHaveBeenCalledTimes(2);
  });
});

const runtime = {
  context: () => ({ outbox }),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: () => () => undefined,
  syncNow: () => Promise.resolve(),
};
const snapshot = {
  bootstrapped: true,
  counts: { pending: 0, rejected: 1, sending: 0 },
  dataVersion: 0,
  expiredWhileOpen: false,
  lastSyncAt: null,
  leaseExpiresAt: null,
  legalAcceptanceRequired: false,
  online: true,
  organizationClosed: false,
  phase: "ready",
  reason: null,
  renewalRefused: false,
  sessionRefused: false,
  syncing: false,
};

const organization = (id: string) => ({
  id,
  name: "Loja do teste",
  role: "owner" as const,
  timezone: SAO_PAULO,
});

function page(organizationId: string) {
  return (
    <RuntimeContext.Provider value={runtime as never}>
      <StaticOrganizationProvider organization={organization(organizationId)}>
        <AttentionPage />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
}

async function pressRedo() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: REDO_BUTTON }));
  await waitFor(() => expect(listBalances).toHaveBeenCalledTimes(1));
}

describe("the page of Pendências with Refazer esta venda on its way", () => {
  it("goes to Vender as before when the person stays", async () => {
    listBalances.mockResolvedValue(answer);
    render(page(ORG));

    await pressRedo();

    await waitFor(() => expect(navigateInApp).toHaveBeenCalledWith("/sales"));
    expect(draftOf().kind).toBe("restored");
  });

  it("writes no draft, no link and does not navigate when the person left", async () => {
    const read = deferred<typeof answer>();
    listBalances.mockReturnValue(read.promise);
    const view = render(page(ORG));
    await pressRedo();

    view.unmount();
    read.resolve(answer);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(draftOf().kind).toBe("none");
    expect(redosOf()).toEqual([]);
    expect(navigateInApp).not.toHaveBeenCalled();
  });

  it("writes nothing and does not navigate when the person changed store", async () => {
    const read = deferred<typeof answer>();
    listBalances.mockReturnValue(read.promise);
    const view = render(page(ORG));
    await pressRedo();

    view.rerender(page(OTHER_ORG));
    read.resolve(answer);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(draftOf().kind).toBe("none");
    expect(redosOf()).toEqual([]);
    expect(navigateInApp).not.toHaveBeenCalled();
  });
});
