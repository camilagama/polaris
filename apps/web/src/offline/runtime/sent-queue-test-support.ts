import type { PushCommandReadModel } from "@polaris/contracts";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { act, useEffect, useRef, useSyncExternalStore } from "react";
import { calendarDayInTimezone } from "../../lib/dates";
import { signOfflineLease } from "../../lib/offline-lease-token";
import type { OutboxCommandInput } from "../outbox/command";
import { MemoryOutboxStorage } from "../outbox/memory-storage";
import { Outbox } from "../outbox/outbox";
import { type PushFunction, syncOutbox } from "../sync-runner";

/**
 * A device with a real queue and a real send, for the screen tests of what is read again after a kept command is
 * sent. The runtime and the connection are stand-ins that the real provider and the real `useLocalWorkspace` read.
 */

export const ORG_A = "0199c2d0-0000-7000-8000-00000000a001";
export const ORG_B = "0199c2d0-0000-7000-8000-00000000a002";
export const NOW = new Date("2026-10-23T15:00:00.000Z");
const DEVICE_ID = "0199c2d0-0000-7000-8000-0000000000d1";

export const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

function emitter() {
  const listeners = new Set<() => void>();
  return {
    emit: () => {
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** What the server has recorded: the screens' reads answer from here. */
export const server = {
  /** The store dates (YYYY-MM-DD) of the sales accepted. */
  saleDays: [] as string[],
  stockReceived: 0,
};

const connectionEvents = emitter();
const runtimeEvents = emitter();
const outboxes = new Map<string, Outbox>();
let online = true;
let openStore: string | null = null;
let copyLost = false;
let queued = 0;

function initialSnapshot() {
  return {
    bootstrapped: true,
    counts: { pending: 0, rejected: 0, sending: 0 },
    dataVersion: 1,
    online: true,
    phase: "off",
    reason: null,
    sessionRefused: false,
    syncing: false,
  };
}
let snapshot = initialSnapshot();

function publish(next: Partial<typeof snapshot>) {
  snapshot = { ...snapshot, ...next };
  runtimeEvents.emit();
}

const fakeRuntime = {
  connectionChanged: () => undefined,
  context: () => {
    const outbox = openStore ? outboxes.get(openStore) : undefined;
    return outbox
      ? {
          organizationId: openStore,
          outbox,
          writer: { recentSalesRows: async () => [] },
        }
      : null;
  },
  getSnapshot: () => snapshot,
  pageReturned: () => undefined,
  retriesQuietly: () => false,
  start: (organizationId: string) => {
    openStore = organizationId;
    publish({ phase: copyLost ? "off" : "ready" });
    return Promise.resolve();
  },
  stop: () => {
    openStore = null;
    publish({ phase: "off" });
    return Promise.resolve();
  },
  subscribe: runtimeEvents.subscribe,
  syncNow: () => Promise.resolve(),
  workSource: () => ({ read: async () => undefined }),
};

function useOnline() {
  return useSyncExternalStore(connectionEvents.subscribe, () => online);
}

/** Stands in for `lib/browser-connection`. */
export const connectionModule = {
  addConnectionTry: () => () => undefined,
  browserConnection: {
    attach: () => () => undefined,
    isOnline: () => online,
    mayRetryRead: () => false,
    subscribe: connectionEvents.subscribe,
  },
  browserSessionLookup: () => Promise.resolve(null),
  lockInBrowser: () => Promise.resolve(false),
  markInBrowser: () => undefined,
  useConnectionOnline: useOnline,
  useConnectionReturn: (onReturn: () => void) => {
    const current = useOnline();
    const before = useRef(current);
    useEffect(() => {
      const returned = current && !before.current;
      before.current = current;
      if (returned) {
        onReturn();
      }
    }, [current, onReturn]);
    return current;
  },
  workerAnswers: () => Promise.resolve(online),
};

/** Stands in for `offline-runtime`: every `new OfflineRuntime()` is this device's. */
export const runtimeModule = {
  OfflineRuntime: class {
    constructor() {
      // biome-ignore lint/correctness/noConstructorReturn: every `new` is the one device of the test
      return fakeRuntime;
    }
  },
};

export function resetDevice() {
  server.saleDays = [];
  server.stockReceived = 0;
  outboxes.clear();
  online = true;
  openStore = null;
  copyLost = false;
  queued = 0;
  snapshot = initialSnapshot();
}

export function queueOf(organizationId: string): Outbox {
  const found = outboxes.get(organizationId);
  if (found) {
    return found;
  }
  const outbox = new Outbox({
    deviceId: DEVICE_ID,
    now: () => NOW,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId: "user-1",
  });
  outboxes.set(organizationId, outbox);
  return outbox;
}

/** A command kept under a valid lease, for the test to put in the queue. */
async function keptCommand(
  organizationId: string,
  type: string,
  payload: OutboxCommandInput["payload"]
): Promise<OutboxCommandInput> {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId: DEVICE_ID,
      epoch: 0,
      expiresAt: new Date(NOW.getTime() + 72 * 3_600_000),
      grantId: uuid(900),
      issuedAt: NOW,
      organizationId,
      userId: "user-1",
    }),
    { id: "k1", secret: "s".repeat(40) }
  );
  queued += 1;
  return {
    baseVersion: null,
    commandId: uuid(queued),
    deviceId: DEVICE_ID,
    lease,
    organizationId,
    payload,
    type,
  };
}

export function saleCommand(
  organizationId = ORG_A,
  occurredAt = "2026-10-23T12:00:00.000Z"
) {
  return keptCommand(organizationId, "sale.confirm", {
    items: [{ quantity: 1, unitPrice: "10.00", variantId: uuid(100) }],
    occurredAt,
  });
}

export function stockEntryCommand(organizationId = ORG_A) {
  return keptCommand(organizationId, "stock.receive", {
    quantity: 5,
    variantId: uuid(100),
  });
}

/** A product registered without a connection, with or without its opening stock. */
export function productCommand(initialStock: { quantity: number } | null) {
  return keptCommand(ORG_A, "product.create", {
    initialStock,
    name: "Caneca",
    productId: uuid(200),
    variantId: uuid(100),
  });
}

/** Waits until the reads of the queue already asked have answered. */
async function settleQueue() {
  await Promise.all([...outboxes.values()].map((outbox) => outbox.snapshot()));
}

/** The runtime wrote to the device: the screens read it again. */
export async function deviceChanged() {
  await act(async () => {
    publish({ dataVersion: snapshot.dataVersion + 1 });
    await settleQueue();
  });
}

/** The runtime counted the queue again, without telling the screens to read the device (`refreshCounts`). */
async function queueCounted() {
  await act(async () => {
    publish({ counts: { ...snapshot.counts } });
    await settleQueue();
  });
}

/** The runtime counts the kept queue, as the real one does; until a test asks, the counts stay at zero. */
export async function countQueue(organizationId = ORG_A) {
  const { pending, rejected, sending } =
    await queueOf(organizationId).snapshot();
  await act(async () => {
    publish({ counts: { pending, rejected, sending } });
    await settleQueue();
  });
}

/** A refused sale sent again from Pendências: a new command takes its place and the queue is only counted. */
export async function resubmit(commandId: string, organizationId = ORG_A) {
  const outbox = queueOf(organizationId);
  const { commands } = await outbox.snapshot();
  const refused = commands.find((command) => command.commandId === commandId);
  if (!refused) {
    throw new Error("not_in_the_queue");
  }
  queued += 1;
  await outbox.replace(commandId, {
    baseVersion: null,
    commandId: uuid(queued),
    deviceId: DEVICE_ID,
    lease: refused.lease,
    organizationId,
    payload: refused.payload,
    type: refused.type,
  });
  await queueCounted();
}

/** "Tentar novamente" on a refused sale: the same command goes back to the queue, which is only counted. */
export async function retry(commandId: string, organizationId = ORG_A) {
  await queueOf(organizationId).retry(commandId);
  await queueCounted();
}

export async function connection(next: boolean) {
  await act(async () => {
    online = next;
    connectionEvents.emit();
    publish({ online: next });
    await settleQueue();
  });
}

export function offlineFromTheStart() {
  online = false;
  snapshot = { ...snapshot, online: false };
}

/** The open copy of the device goes (and comes back): the queue stays. */
export async function deviceCopy(lost: boolean) {
  await act(async () => {
    copyLost = lost;
    publish({ phase: lost ? "off" : "ready" });
    await settleQueue();
  });
}

export async function discard(commandId: string, organizationId = ORG_A) {
  await queueOf(organizationId).discard(commandId);
  await deviceChanged();
}

/**
 * The send of the runtime: the queue goes out, the server records what it accepts BEFORE answering, and the screens
 * are told once, at the end, to read the device again.
 */
export async function send(
  verdict: (commandId: string) => "accepted" | "rejected" = () => "accepted",
  gate: Promise<void> = Promise.resolve(),
  organizationId = ORG_A
) {
  const push: PushFunction = async ({
    commands,
  }: {
    commands: PushCommandReadModel[];
  }) => {
    await gate;
    return {
      results: commands.map((command) => {
        const status = verdict(command.commandId);
        if (status === "accepted") {
          if (command.type === "sale.confirm") {
            const { occurredAt } = command.payload as { occurredAt: string };
            server.saleDays.push(
              calendarDayInTimezone(new Date(occurredAt), "America/Sao_Paulo")
            );
          } else {
            server.stockReceived += 1;
          }
        }
        return {
          code: status === "accepted" ? null : "insufficient_stock",
          commandId: command.commandId,
          replayed: false,
          result: null,
          status,
        };
      }),
    };
  };
  await syncOutbox({ outbox: queueOf(organizationId), push });
  await queueCounted();
  await deviceChanged();
}

/** An answer the test gives when it wants to. */
export function held<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

/** The server's answer to `report.periodSummary`: what was sold inside the period asked. */
export function periodSummaryOf({ from, to }: { from: string; to: string }) {
  const days: string[] = [];
  for (
    let time = Date.parse(`${from}T00:00:00.000Z`);
    time <= Date.parse(`${to}T00:00:00.000Z`);
    time += 86_400_000
  ) {
    days.push(new Date(time).toISOString().slice(0, 10));
  }
  const sold = server.saleDays.filter((day) => day >= from && day <= to);
  const count = sold.length;
  const money = `${count * 10}.00`;
  return {
    cards: {
      items: count,
      marginPercent: null,
      netSales: money,
      operatingResult: money,
      salesCount: count,
      ticket: count ? "10.00" : "0.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "0.00",
      commercialSurcharges: "0.00",
      contributionMargin: money,
      discounts: "0.00",
      estimatedOperatingResult: money,
      grossProfit: money,
      grossSales: money,
      linkedExpenses: "0.00",
      netSales: money,
      operatingExpenses: "0.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    daily: days.map((date) => {
      const dayCount = sold.filter((day) => day === date).length;
      const net = `${dayCount * 10}.00`;
      return {
        costs: "0.00",
        date,
        netSales: net,
        operatingExpenses: "0.00",
        operatingResult: net,
        salesCount: dayCount,
      };
    }),
    generatedAt: NOW.toISOString(),
    period: { from, to },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: count,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: count,
    },
  };
}
