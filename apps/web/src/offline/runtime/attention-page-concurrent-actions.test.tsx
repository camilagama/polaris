// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import { browserStorage } from "../../lib/current-organization-model";
import { sessionStorageOrNull } from "../../sales/sale-attempt-storage";
import { readSaleDraft } from "../../sales/sale-draft-storage";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

const listBalances = vi.hoisted(() => vi.fn());
const navigateInApp = vi.hoisted(() => vi.fn());
const discard = vi.hoisted(() => vi.fn());
const resubmit = vi.hoisted(() => vi.fn());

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
vi.mock("../attention", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../attention")>()),
  discardAttentionItem: discard,
  resubmitAttentionItem: resubmit,
}));

import { REDO_BUSY_MESSAGE, REDO_OFFLINE_MESSAGE } from "../sale-redo";
import { readSaleRedos } from "../sale-redo-storage";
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
const NO_PENDING = "Nenhuma pendência de envio.";
const DISCARD_FAILED = "Não foi possível descartar. Tente novamente.";
const RESUBMIT_FAILED = "Não foi possível reenviar. Tente novamente.";

/** Refused for stock: the card offers to send again and to discard. */
const STOCK = "insufficient_stock";
/** Refused for the authorization: the card offers to redo and to discard. */
const REVOKED = "authorization_revoked";

type Action = "discard" | "redo" | "resubmit";

const refusedSale = (
  commandId: string,
  seq: number,
  code: string
): OutboxCommand => ({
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
  rejection: { at: "2026-11-10T21:00:00.000Z", code },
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

function deferred<T = void>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

let queue: OutboxCommand[] = [];
/** Each read of the queue takes the next hold, if any: it answers late with what the queue was when it began. */
let holds: Promise<void>[] = [];
let reads = 0;
const outbox = {
  snapshot: () => {
    reads += 1;
    const commands = [...queue];
    const hold = holds.shift();
    return hold
      ? hold.then(() => ({ commands }))
      : Promise.resolve({ commands });
  },
} as unknown as Outbox;

const leave = (commandId: string) => {
  queue = queue.filter((command) => command.commandId !== commandId);
};

const listeners = new Set<() => void>();
const readySnapshot = {
  bootstrapped: true,
  counts: { pending: 0, rejected: 2, sending: 0 },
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
let snapshot = readySnapshot;

const changeCounts = () => {
  snapshot = { ...snapshot, counts: { ...snapshot.counts } };
  for (const listener of listeners) {
    listener();
  }
};

const runtime = {
  context: () => ({ lease: "lease", outbox }),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  syncNow: () => Promise.resolve(),
};

function Page() {
  useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
  return <AttentionPage />;
}

async function mount(first: string, second: string) {
  queue = [refusedSale(FIRST, 1, first), refusedSale(SECOND, 2, second)];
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
        <Page />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
  await waitFor(() => expect(cards()).toHaveLength(2));
}

const cards = () =>
  Array.from(document.querySelectorAll<HTMLElement>("li[data-command-id]"));
const cardOf = (commandId: string) =>
  document.querySelector<HTMLElement>(`li[data-command-id="${commandId}"]`);
const commandButtons = (commandId: string) =>
  Array.from(
    cardOf(commandId)?.querySelectorAll<HTMLButtonElement>(
      'button[id^="attention-"]'
    ) ?? []
  );
const allOff = (commandId: string) => {
  const buttons = commandButtons(commandId);
  return buttons.length > 0 && buttons.every((button) => button.disabled);
};
const allOn = (commandId: string) => {
  const buttons = commandButtons(commandId);
  return buttons.length > 0 && buttons.every((button) => !button.disabled);
};
const noticesOf = (commandId: string) =>
  Array.from(cardOf(commandId)?.querySelectorAll('[role="alert"]') ?? []).map(
    (notice) => notice.textContent
  );

const BUTTON_PREFIX: Record<Action, string> = {
  discard: "attention-discard-",
  redo: "attention-redo_sale-",
  resubmit: "attention-resubmit-",
};

function buttonOf(commandId: string, action: Action): HTMLButtonElement {
  const button = document.getElementById(
    `${BUTTON_PREFIX[action]}${commandId}`
  );
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`no ${action} button`);
  }
  return button;
}

function confirmButtonOf(commandId: string): HTMLButtonElement {
  const button = Array.from(
    cardOf(commandId)?.querySelectorAll("button") ?? []
  ).find((candidate) => candidate.textContent === "Confirmar descarte");
  if (!button) {
    throw new Error("no confirm button");
  }
  return button;
}

/** The button that sends the command: for a discard, the one of the confirmation, which this opens. */
function senderOf(commandId: string, action: Action): HTMLButtonElement {
  if (action !== "discard") {
    return buttonOf(commandId, action);
  }
  act(() => buttonOf(commandId, "discard").click());
  return confirmButtonOf(commandId);
}

const running = new Map<string, ReturnType<typeof deferred<void>>>();

function send(commandId: string, action: Action) {
  const button = senderOf(commandId, action);
  act(() => button.click());
}

/** Ends the command of one card; a redo ends through the read of the balances it asked. */
async function finish(commandId: string, outcome: "failed" | "ok" = "ok") {
  const run = running.get(commandId);
  if (!run) {
    throw new Error("command not running");
  }
  await act(async () => {
    if (outcome === "ok") {
      run.resolve();
    } else {
      run.reject(new Error("failed"));
    }
    await new Promise((done) => setImmediate(done));
  });
}

/** The reads of the balances asked by the redos, each held until the test answers it. */
const balanceReads: ReturnType<typeof deferred<{ entries: unknown[] }>>[] = [];

async function answerBalances(
  position: number,
  outcome: "failed" | "ok" = "ok"
) {
  await waitFor(() => expect(balanceReads.length).toBeGreaterThan(position));
  await act(async () => {
    if (outcome === "ok") {
      balanceReads[position]?.resolve({ entries: [balance] });
    } else {
      balanceReads[position]?.reject(new Error("offline"));
    }
    await new Promise((done) => setImmediate(done));
  });
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  holds = [];
  reads = 0;
  snapshot = readySnapshot;
  running.clear();
  balanceReads.length = 0;
  const hold = (item: { commandId: string }) => {
    const run = deferred();
    running.set(item.commandId, run);
    return run.promise;
  };
  discard.mockImplementation(hold);
  resubmit.mockImplementation(hold);
  listBalances.mockImplementation(() => {
    const read = deferred<{ entries: unknown[] }>();
    balanceReads.push(read);
    return read.promise;
  });
});

afterEach(() => {
  cleanup();
  listeners.clear();
  vi.useRealTimers();
  listBalances.mockReset();
  navigateInApp.mockReset();
  discard.mockReset();
  resubmit.mockReset();
});

describe("Pendências with two commands at once", () => {
  it.each([
    ["resubmit", STOCK, "resubmit", STOCK],
    ["resubmit", STOCK, "discard", STOCK],
    ["discard", STOCK, "resubmit", STOCK],
  ] as const)(
    "keeps each card off until its own command ends (%s, then %s), the second ending first",
    async (first, firstCode, second, secondCode) => {
      await mount(firstCode, secondCode);

      send(FIRST, first);
      send(SECOND, second);

      expect(allOff(FIRST)).toBe(true);
      expect(allOff(SECOND)).toBe(true);
      await finish(SECOND);
      await waitFor(() => expect(allOn(SECOND)).toBe(true));
      expect(allOff(FIRST)).toBe(true);
      await finish(FIRST);
      await waitFor(() => expect(allOn(FIRST)).toBe(true));
    }
  );

  it("keeps the second card off when the first command ends first", async () => {
    await mount(STOCK, STOCK);

    send(FIRST, "resubmit");
    send(SECOND, "resubmit");
    await finish(FIRST);

    await waitFor(() => expect(allOn(FIRST)).toBe(true));
    expect(allOff(SECOND)).toBe(true);
  });

  it("keeps a resubmission off while a redo of another card runs and ends", async () => {
    await mount(STOCK, REVOKED);

    send(FIRST, "resubmit");
    send(SECOND, "redo");

    expect(allOff(FIRST)).toBe(true);
    await answerBalances(0, "failed");
    await waitFor(() => expect(allOn(SECOND)).toBe(true));
    expect(allOff(FIRST)).toBe(true);
  });

  it("keeps a redo off while a command of another card starts and ends", async () => {
    await mount(REVOKED, STOCK);

    send(FIRST, "redo");
    send(SECOND, "resubmit");

    expect(allOff(FIRST)).toBe(true);
    await finish(SECOND);
    await waitFor(() => expect(allOn(SECOND)).toBe(true));
    expect(allOff(FIRST)).toBe(true);
    await answerBalances(0, "failed");
    await waitFor(() => expect(allOn(FIRST)).toBe(true));
  });
});

describe("Pendências with a second tap before the screen is redrawn", () => {
  it.each([
    ["resubmit", STOCK, resubmit],
    ["discard", STOCK, discard],
    ["redo", REVOKED, listBalances],
  ] as const)("sends the %s of a card once", async (action, code, sent) => {
    await mount(code, STOCK);
    const button = senderOf(FIRST, action);

    // inside one act nothing is redrawn between the two clicks
    await act(async () => {
      button.click();
      button.click();
      await new Promise((done) => setImmediate(done));
    });

    expect(sent).toHaveBeenCalledTimes(1);
  });

  it("takes the next tap once the command has ended", async () => {
    await mount(STOCK, STOCK);

    send(FIRST, "resubmit");
    await finish(FIRST);
    await waitFor(() => expect(allOn(FIRST)).toBe(true));
    send(FIRST, "resubmit");

    expect(resubmit).toHaveBeenCalledTimes(2);
  });
});

describe("Pendências with two commands ending out of order", () => {
  it("does not bring back a card with the older read of the end of a command", async () => {
    await mount(STOCK, STOCK);
    send(FIRST, "resubmit");
    send(SECOND, "resubmit");
    const late = deferred();
    holds = [late.promise];
    const before = reads;

    leave(FIRST);
    await finish(FIRST);
    await waitFor(() => expect(reads).toBe(before + 1));
    leave(SECOND);
    await finish(SECOND);
    expect(await screen.findByText(NO_PENDING)).toBeTruthy();

    await act(async () => {
      late.resolve();
      await new Promise((done) => setImmediate(done));
    });

    expect(cards()).toHaveLength(0);
    expect(screen.getByText(NO_PENDING)).toBeTruthy();
  });

  it("does not bring back a card with an older read asked by a change of the queue", async () => {
    await mount(STOCK, STOCK);
    send(FIRST, "resubmit");
    const late = deferred();
    holds = [late.promise];
    const before = reads;
    act(() => changeCounts());
    await waitFor(() => expect(reads).toBe(before + 1));

    leave(FIRST);
    await finish(FIRST);
    await waitFor(() => expect(cards()).toHaveLength(1));
    await act(async () => {
      late.resolve();
      await new Promise((done) => setImmediate(done));
    });

    expect(cards()).toHaveLength(1);
    expect(cardOf(FIRST)).toBeNull();
  });

  it("keeps the failure of one card when the command of the other fails later", async () => {
    await mount(STOCK, STOCK);
    send(FIRST, "resubmit");
    send(SECOND, "discard");

    await finish(FIRST, "failed");
    await finish(SECOND, "failed");

    await waitFor(() => expect(noticesOf(SECOND)).toEqual([DISCARD_FAILED]));
    expect(noticesOf(FIRST)).toEqual([RESUBMIT_FAILED]);
  });

  it("keeps the failure of one card when the command of the other ends well", async () => {
    await mount(STOCK, STOCK);
    send(FIRST, "resubmit");
    send(SECOND, "resubmit");

    await finish(FIRST, "failed");
    await finish(SECOND);

    await waitFor(() => expect(allOn(SECOND)).toBe(true));
    expect(noticesOf(FIRST)).toEqual([RESUBMIT_FAILED]);
    expect(noticesOf(SECOND)).toEqual([]);
  });

  it("keeps the failure of one card when the person acts on the other, and drops it when the card is tried again", async () => {
    await mount(STOCK, STOCK);
    send(FIRST, "resubmit");
    await finish(FIRST, "failed");
    await waitFor(() => expect(noticesOf(FIRST)).toEqual([RESUBMIT_FAILED]));

    send(SECOND, "resubmit");
    expect(noticesOf(FIRST)).toEqual([RESUBMIT_FAILED]);

    send(FIRST, "resubmit");
    expect(noticesOf(FIRST)).toEqual([]);
  });

  it("keeps why a redo did not open when the redo of the other card does not either", async () => {
    await mount(REVOKED, REVOKED);
    send(FIRST, "redo");
    await waitFor(() => expect(balanceReads).toHaveLength(1));
    send(SECOND, "redo");

    await answerBalances(0, "failed");
    await answerBalances(1, "failed");

    await waitFor(() =>
      expect(noticesOf(SECOND)).toEqual([REDO_OFFLINE_MESSAGE])
    );
    expect(noticesOf(FIRST)).toEqual([REDO_OFFLINE_MESSAGE]);

    send(FIRST, "redo");

    expect(noticesOf(FIRST)).toEqual([]);
    expect(noticesOf(SECOND)).toEqual([REDO_OFFLINE_MESSAGE]);
  });
});

describe("Pendências and the focus with two commands at once", () => {
  /** A browser drops the focus of a button that is disabled; happy-dom keeps it there. */
  const dropFocus = () =>
    act(() => {
      const active = document.activeElement as HTMLButtonElement;
      active.disabled = false;
      active.blur();
      active.disabled = true;
    });

  function press(commandId: string, action: Action = "resubmit") {
    const button = buttonOf(commandId, action);
    act(() => {
      button.focus();
      button.click();
    });
    dropFocus();
  }

  it("leaves the focus with the last card the person acted on while its command runs", async () => {
    await mount(STOCK, STOCK);
    press(FIRST);
    press(SECOND);

    await finish(FIRST);
    await waitFor(() => expect(allOn(FIRST)).toBe(true));

    expect(cardOf(FIRST)?.contains(document.activeElement)).toBe(false);
    await finish(SECOND);
    await waitFor(() =>
      expect(document.activeElement).toBe(buttonOf(SECOND, "resubmit"))
    );
  });

  it("keeps the focus for the last card when both commands end before the screen is drawn again", async () => {
    await mount(STOCK, STOCK);
    press(FIRST);
    press(SECOND);

    await act(async () => {
      running.get(SECOND)?.resolve();
      await new Promise((done) => setImmediate(done));
      running.get(FIRST)?.resolve();
      await new Promise((done) => setImmediate(done));
    });
    await waitFor(() => expect(allOn(FIRST)).toBe(true));

    expect(document.activeElement).toBe(buttonOf(SECOND, "resubmit"));
  });

  it("does not take the focus to why a redo did not open while the person is on another card", async () => {
    await mount(REVOKED, STOCK);
    press(FIRST, "redo");
    press(SECOND);

    await answerBalances(0, "failed");
    await waitFor(() =>
      expect(noticesOf(FIRST)).toEqual([REDO_OFFLINE_MESSAGE])
    );

    expect(cardOf(FIRST)?.contains(document.activeElement)).toBe(false);
  });

  it("gives the focus back to the last card acted on when the other command ends after it", async () => {
    await mount(STOCK, STOCK);
    press(FIRST);
    press(SECOND);

    await finish(SECOND);
    await waitFor(() =>
      expect(document.activeElement).toBe(buttonOf(SECOND, "resubmit"))
    );
    await finish(FIRST);
    await waitFor(() => expect(allOn(FIRST)).toBe(true));

    expect(document.activeElement).toBe(buttonOf(SECOND, "resubmit"));
  });
});

describe("Pendências with two redos at once", () => {
  it.each([
    [0, 1],
    [1, 0],
  ])(
    "opens Vender with one sale only and keeps it (answers %i then %i)",
    async (first, second) => {
      await mount(REVOKED, REVOKED);
      const ids = [FIRST, SECOND];
      send(FIRST, "redo");
      await waitFor(() => expect(balanceReads).toHaveLength(1));
      send(SECOND, "redo");
      const draft = () =>
        readSaleDraft(sessionStorageOrNull(), ORG, NOW, SAO_PAULO);

      await answerBalances(first);
      await waitFor(() => expect(navigateInApp).toHaveBeenCalledTimes(1));
      const opened = draft();
      await answerBalances(second);

      await waitFor(() =>
        expect(noticesOf(ids[second] as string)).toEqual([REDO_BUSY_MESSAGE])
      );
      expect(navigateInApp).toHaveBeenCalledTimes(1);
      expect(draft()).toEqual(opened);
      expect(
        readSaleRedos(browserStorage(), NAMESPACE).map(
          (redo) => redo.refusedCommandId
        )
      ).toEqual([ids[first]]);
    }
  );
});
