// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances: vi.fn() } },
}));
vi.mock("../../app-shell/address", () => ({ navigateInApp: vi.fn() }));
vi.mock("./logout-control", () => ({
  LogoutNotices: () => <p>Avisos de sair</p>,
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
const OTHER_ORG = uuid(4);
const MUG = uuid(10);
const NAMESPACE = uuid(3) as NamespaceKey;
const FIRST = uuid(500);
const SECOND = uuid(501);
const SAO_PAULO = "America/Sao_Paulo";
const NOW = new Date("2026-11-11T15:00:00.000Z");
const TITLE = "Pendências";
const NO_PENDING = "Nenhuma pendência de envio.";
const READING = "Conferindo as pendências…";
const READ_FAILED = "Não foi possível ler as pendências deste aparelho.";
const RETRY = "Tentar novamente";
const LOGOUT_NOTICE = "Avisos de sair";
const HELP = "Sobre Pendências";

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
        quantity: seq,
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
  rejection: { at: "2026-11-10T21:00:00.000Z", code: "insufficient_stock" },
  seq,
  status: "rejected",
  type: "sale.confirm",
});

interface Queue {
  commands: OutboxCommand[];
}
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const snapshotRead = vi.hoisted(() => vi.fn());
const outbox = { snapshot: snapshotRead } as unknown as Outbox;

let hasContext = true;
const listeners = new Set<() => void>();
let snapshot = makeSnapshot(2);

function makeSnapshot(rejected: number) {
  return {
    bootstrapped: true,
    counts: { pending: 0, rejected, sending: 0 },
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
}

function changeRuntime(next: Partial<ReturnType<typeof makeSnapshot>>) {
  snapshot = { ...snapshot, ...next };
  act(() => {
    for (const listener of listeners) {
      listener();
    }
  });
}

const settleReads = () =>
  act(async () => {
    await Array.from({ length: 10 }).reduce<Promise<void>>(
      (turns) => turns.then(() => undefined),
      Promise.resolve()
    );
  });

function changeQueueFigures(rejected: number) {
  snapshot = makeSnapshot(rejected);
  act(() => {
    for (const listener of listeners) {
      listener();
    }
  });
}

const runtime = {
  context: () => (hasContext ? { lease: "lease", outbox } : null),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  syncNow: () => Promise.resolve(),
};

function tree(organizationId: string) {
  return (
    <RuntimeContext.Provider value={runtime as never}>
      <StaticOrganizationProvider
        organization={{
          id: organizationId,
          name: "Loja do teste",
          role: "owner" as const,
          timezone: SAO_PAULO,
        }}
      >
        <AttentionPage />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
}

const mount = (organizationId: string = ORG) => {
  const view = render(tree(organizationId));
  return (next: string) => view.rerender(tree(next));
};
const cards = () =>
  Array.from(document.querySelectorAll<HTMLElement>("li[data-cause]"));
const title = () => screen.getByRole("heading", { level: 1, name: TITLE });
const retryButton = () => screen.getByRole("button", { name: RETRY });
const queueOf = (...commands: OutboxCommand[]): Queue => ({
  commands,
});

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  hasContext = true;
  snapshot = makeSnapshot(2);
  listeners.clear();
  snapshotRead.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Pendências before and after the queue is read", () => {
  it("shows the wait, never the empty state, while the queue is being read", async () => {
    const reading = deferred<Queue>();
    snapshotRead.mockReturnValue(reading.promise);
    mount();

    expect(screen.getByText(READING)).toBeTruthy();
    expect(screen.queryByText(NO_PENDING)).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();

    reading.resolve(queueOf());

    expect(await screen.findByText(NO_PENDING)).toBeTruthy();
    expect(screen.queryByText(READING)).toBeNull();
  });

  it("keeps waiting, not empty, when the runtime has no context of the queue yet", async () => {
    hasContext = false;
    mount();

    await act(() => Promise.resolve());
    expect(screen.getByText(READING)).toBeTruthy();
    expect(screen.queryByText(NO_PENDING)).toBeNull();
    expect(snapshotRead).not.toHaveBeenCalled();
  });

  it("says the queue could not be read, with the refused records still counted, and never the empty state", async () => {
    snapshotRead.mockRejectedValue(new Error("indexeddb"));
    mount();

    expect(await screen.findByText(READ_FAILED)).toBeTruthy();
    expect(retryButton()).toBeTruthy();
    expect(screen.queryByText(NO_PENDING)).toBeNull();
    expect(screen.queryByText(READING)).toBeNull();
    expect(title()).toBeTruthy();
    expect(screen.getByText(LOGOUT_NOTICE)).toBeTruthy();
  });

  it("reads again from the button, shows the cards and puts the focus on the title", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    snapshotRead.mockResolvedValue(
      queueOf(refusedSale(FIRST, 1), refusedSale(SECOND, 2))
    );
    mount();
    await screen.findByText(READ_FAILED);

    await userEvent.setup().click(retryButton());

    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(screen.queryByText(READ_FAILED)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });

  it("leaves the focus where the person went while the read was running", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    const reading = deferred<Queue>();
    snapshotRead.mockReturnValueOnce(reading.promise);
    mount();
    await screen.findByText(READ_FAILED);
    const other = document.createElement("input");
    document.body.append(other);

    await userEvent.setup().click(retryButton());
    act(() => other.focus());
    reading.resolve(queueOf(refusedSale(FIRST, 1)));

    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it("does not offer the (i) while the queue could not be read, and offers it once it was", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    snapshotRead.mockResolvedValue(queueOf(refusedSale(FIRST, 1)));
    mount();
    await screen.findByText(READ_FAILED);

    expect(screen.queryByRole("button", { name: HELP })).toBeNull();

    await userEvent.setup().click(retryButton());

    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(screen.getByRole("button", { name: HELP })).toBeTruthy();
  });

  it("tries again after a press that found no context of the queue, and the next press reads", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    snapshotRead.mockResolvedValue(queueOf(refusedSale(FIRST, 1)));
    mount();
    await screen.findByText(READ_FAILED);
    hasContext = false;
    const user = userEvent.setup();

    await user.click(retryButton());
    await settleReads();

    expect(snapshotRead).toHaveBeenCalledTimes(1);
    expect(screen.getByText(READ_FAILED)).toBeTruthy();
    expect(retryButton().getAttribute("aria-disabled")).toBeNull();
    expect(document.activeElement).toBe(retryButton());

    hasContext = true;
    await user.click(retryButton());

    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(snapshotRead).toHaveBeenCalledTimes(2);
  });

  it("moves the focus from the button to the title when an automatic read takes the notice off", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    snapshotRead.mockResolvedValue(queueOf(refusedSale(FIRST, 1)));
    mount();
    await screen.findByText(READ_FAILED);
    act(() => retryButton().focus());

    changeQueueFigures(3);

    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(screen.queryByText(READ_FAILED)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });

  it("does not pull the focus when an automatic read takes the notice off and the person is on another control", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    snapshotRead.mockResolvedValue(queueOf(refusedSale(FIRST, 1)));
    mount();
    await screen.findByText(READ_FAILED);
    const other = document.createElement("input");
    document.body.append(other);
    try {
      act(() => other.focus());

      changeQueueFigures(3);

      await waitFor(() => expect(cards()).toHaveLength(1));
      await settleReads();
      expect(document.activeElement).toBe(other);
    } finally {
      other.remove();
    }
  });

  it("does not move the focus to the title when an automatic read takes the notice off and nothing had the focus", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    snapshotRead.mockResolvedValue(queueOf(refusedSale(FIRST, 1)));
    mount();
    await screen.findByText(READ_FAILED);
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(document.activeElement).toBe(document.body);

    changeQueueFigures(3);

    await waitFor(() => expect(cards()).toHaveLength(1));
    await settleReads();
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps the notice and the focus on the button when the read fails again", async () => {
    snapshotRead.mockRejectedValue(new Error("indexeddb"));
    mount();
    await screen.findByText(READ_FAILED);
    const user = userEvent.setup();

    await user.click(retryButton());
    await waitFor(() => expect(snapshotRead).toHaveBeenCalledTimes(2));
    await user.click(retryButton());
    await waitFor(() => expect(snapshotRead).toHaveBeenCalledTimes(3));

    expect(screen.getByText(READ_FAILED)).toBeTruthy();
    expect(screen.queryByText(NO_PENDING)).toBeNull();
    await waitFor(() =>
      expect(retryButton().getAttribute("aria-disabled")).toBeNull()
    );
    expect(document.activeElement).toBe(retryButton());
  });

  it("makes one read for two presses while the read is running", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    const reading = deferred<Queue>();
    snapshotRead.mockReturnValueOnce(reading.promise);
    mount();
    await screen.findByText(READ_FAILED);
    const user = userEvent.setup();

    await user.click(retryButton());
    await waitFor(() =>
      expect(retryButton().getAttribute("aria-disabled")).toBe("true")
    );
    await user.click(retryButton());
    await user.click(retryButton());

    expect(snapshotRead).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(retryButton());
    reading.resolve(queueOf(refusedSale(FIRST, 1)));
    await waitFor(() => expect(cards()).toHaveLength(1));
  });

  it("keeps the cards on the screen when an automatic read fails afterwards", async () => {
    snapshotRead.mockResolvedValueOnce(
      queueOf(refusedSale(FIRST, 1), refusedSale(SECOND, 2))
    );
    mount();
    await waitFor(() => expect(cards()).toHaveLength(2));

    snapshotRead.mockRejectedValue(new Error("indexeddb"));
    changeQueueFigures(3);
    await waitFor(() => expect(snapshotRead).toHaveBeenCalledTimes(2));
    await settleReads();

    expect(cards()).toHaveLength(2);
    expect(screen.queryByText(READ_FAILED)).toBeNull();
    expect(screen.queryByText(NO_PENDING)).toBeNull();
  });

  it("does not show the cards of the previous store while the new one is being read", async () => {
    snapshotRead.mockResolvedValueOnce(
      queueOf(refusedSale(FIRST, 1), refusedSale(SECOND, 2))
    );
    const switchTo = mount();
    await waitFor(() => expect(cards()).toHaveLength(2));

    const reading = deferred<Queue>();
    snapshotRead.mockReturnValue(reading.promise);
    switchTo(OTHER_ORG);

    expect(cards()).toHaveLength(0);
    expect(screen.getByText(READING)).toBeTruthy();
    expect(screen.queryByText(NO_PENDING)).toBeNull();

    reading.resolve(queueOf());
    expect(await screen.findByText(NO_PENDING)).toBeTruthy();
  });

  it("reads once the context of the queue appears with the ready phase", async () => {
    hasContext = false;
    snapshot = { ...makeSnapshot(2), phase: "preparing" };
    snapshotRead.mockResolvedValue(queueOf(refusedSale(FIRST, 1)));
    mount();
    await settleReads();
    expect(snapshotRead).not.toHaveBeenCalled();

    hasContext = true;
    changeRuntime({ phase: "ready" });

    await waitFor(() => expect(cards()).toHaveLength(1));
  });

  it("makes one read for two presses in the same instant", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    const reading = deferred<Queue>();
    snapshotRead.mockReturnValueOnce(reading.promise);
    mount();
    await screen.findByText(READ_FAILED);
    const button = retryButton();

    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });

    expect(snapshotRead).toHaveBeenCalledTimes(2);
    reading.resolve(queueOf(refusedSale(FIRST, 1)));
    await waitFor(() => expect(cards()).toHaveLength(1));
  });

  it("does not take the focus back when the person went elsewhere, even after it came loose, and the read fails again", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    const reading = deferred<Queue>();
    snapshotRead.mockReturnValueOnce(reading.promise);
    mount();
    await screen.findByText(READ_FAILED);
    const other = document.createElement("input");
    document.body.append(other);
    try {
      await userEvent.setup().click(retryButton());
      act(() => (document.activeElement as HTMLElement | null)?.blur());
      expect(document.activeElement).toBe(document.body);
      act(() => other.focus());
      reading.reject(new Error("indexeddb"));
      await settleReads();

      await waitFor(() =>
        expect(retryButton().getAttribute("aria-disabled")).toBeNull()
      );
      expect(screen.getByText(READ_FAILED)).toBeTruthy();
      expect(document.activeElement).toBe(other);
    } finally {
      other.remove();
    }
  });

  it("does not take the focus back when the person goes from the button straight to another field while the read runs and it fails again", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    const reading = deferred<Queue>();
    snapshotRead.mockReturnValueOnce(reading.promise);
    mount();
    await screen.findByText(READ_FAILED);
    const other = document.createElement("input");
    document.body.append(other);
    try {
      await userEvent.setup().click(retryButton());
      expect(document.activeElement).toBe(retryButton());
      act(() => other.focus());
      reading.reject(new Error("indexeddb"));
      await settleReads();

      await waitFor(() =>
        expect(retryButton().getAttribute("aria-disabled")).toBeNull()
      );
      expect(screen.getByText(READ_FAILED)).toBeTruthy();
      expect(document.activeElement).toBe(other);
    } finally {
      other.remove();
    }
  });

  it("puts the focus back on the button when the read fails again and the focus had come loose while it ran", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    const reading = deferred<Queue>();
    snapshotRead.mockReturnValueOnce(reading.promise);
    mount();
    await screen.findByText(READ_FAILED);

    await userEvent.setup().click(retryButton());
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(document.activeElement).toBe(document.body);
    reading.reject(new Error("indexeddb"));

    await waitFor(() => expect(document.activeElement).toBe(retryButton()));
    expect(screen.getByText(READ_FAILED)).toBeTruthy();
  });

  it("drops the answer of a read that left with the previous store", async () => {
    snapshotRead.mockRejectedValueOnce(new Error("indexeddb"));
    const leaving = deferred<Queue>();
    snapshotRead.mockReturnValueOnce(leaving.promise);
    const switchTo = mount();
    await screen.findByText(READ_FAILED);
    await userEvent.setup().click(retryButton());

    const arriving = deferred<Queue>();
    snapshotRead.mockReturnValue(arriving.promise);
    switchTo(OTHER_ORG);
    arriving.resolve(queueOf());
    expect(await screen.findByText(NO_PENDING)).toBeTruthy();

    leaving.resolve(queueOf(refusedSale(FIRST, 1)));
    await settleReads();

    expect(screen.getByText(NO_PENDING)).toBeTruthy();
    expect(cards()).toHaveLength(0);
  });
});
