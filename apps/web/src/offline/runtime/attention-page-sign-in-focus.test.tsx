// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import { settleLateRead } from "../../lib/late-read-test-support";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";
import type { LogoutFlowResult } from "./logout-flow";

const listBalances = vi.hoisted(() => vi.fn());
const discard = vi.hoisted(() => vi.fn());
const resubmit = vi.hoisted(() => vi.fn());
const logoutDependencies = vi.hoisted(() => vi.fn());
const flow = vi.hoisted(() => ({
  discardAndLeave: vi.fn(),
  startLogout: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances } },
}));
vi.mock("../../app-shell/address", () => ({ navigateInApp: vi.fn() }));
vi.mock("./logout-dependencies", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./logout-dependencies")>()),
  logoutDependencies,
}));
vi.mock("./logout-flow", () => flow);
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
const NAMESPACE = uuid(3) as NamespaceKey;
const FIRST = uuid(500);
const SECOND = uuid(501);
const RESUBMIT_FAILED = "Não foi possível reenviar. Tente novamente.";

/** Refused for stock: the card offers to send again and to discard. */
const STOCK = "insufficient_stock";
/** Refused for the authorization: the card offers to redo, to sign in again and to discard. */
const REVOKED = "authorization_revoked";
/** Made by another account: the card offers to sign in again and to try again. */
const OTHER_ACCOUNT = "session_changed";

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
        variantId: uuid(10),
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
const outbox = {
  snapshot: () => Promise.resolve({ commands: [...queue] }),
} as unknown as Outbox;

const snapshot = {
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
const runtime = {
  context: () => ({ lease: "lease", outbox }),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: () => () => undefined,
  syncNow: () => Promise.resolve(),
};

async function mount(first: string, second: string) {
  queue = [refusedSale(FIRST, 1, first), refusedSale(SECOND, 2, second)];
  render(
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
  await waitFor(() =>
    expect(document.querySelectorAll("li[data-command-id]")).toHaveLength(2)
  );
}

const cardOf = (commandId: string) =>
  document.querySelector<HTMLElement>(`li[data-command-id="${commandId}"]`);
const noticesOf = (commandId: string) =>
  Array.from(cardOf(commandId)?.querySelectorAll('[role="alert"]') ?? []).map(
    (notice) => notice.textContent
  );
/** "Sair e entrar de novo" stays off while the sign-out runs, whatever the command of the card does. */
const commandsOn = (commandId: string) =>
  Array.from(
    cardOf(commandId)?.querySelectorAll<HTMLButtonElement>(
      'button[id^="attention-"]:not([id^="attention-sign-in-"])'
    ) ?? []
  ).every((button) => !button.disabled);

function buttonById(id: string): HTMLButtonElement {
  const button = document.getElementById(id);
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`no button ${id}`);
  }
  return button;
}

const resubmitButton = (commandId: string) =>
  buttonById(`attention-resubmit-${commandId}`);
const signInButton = (commandId: string) =>
  buttonById(`attention-sign-in-${commandId}`);
const byName = (name: string) => screen.getByRole("button", { name });

/** A browser drops the focus of a button that is disabled; happy-dom keeps it there. */
const dropFocus = () =>
  act(() => {
    const active = document.activeElement as HTMLButtonElement;
    const { disabled } = active;
    active.disabled = false;
    active.blur();
    active.disabled = disabled;
  });

function press(button: HTMLButtonElement) {
  act(() => {
    button.focus();
    button.click();
  });
  dropFocus();
}

type Action = "discard" | "redo" | "resubmit";

const running: ReturnType<typeof deferred<void>>[] = [];
const balanceReads: ReturnType<typeof deferred<{ entries: unknown[] }>>[] = [];
let signingOut = deferred<LogoutFlowResult>();

/** Starts the command of the first card as a tap does. */
async function startOnFirst(action: Action) {
  if (action === "discard") {
    act(() => buttonById(`attention-discard-${FIRST}`).click());
    press(byName("Confirmar descarte") as HTMLButtonElement);
    return;
  }
  if (action === "resubmit") {
    press(resubmitButton(FIRST));
    return;
  }
  press(buttonById(`attention-redo_sale-${FIRST}`));
  await waitFor(() => expect(balanceReads).toHaveLength(1));
}

/** Ends the command of the first card; a redo ends through the read of the balances it asked. */
async function endFirst(action: Action, outcome: "failed" | "sent") {
  if (outcome === "sent") {
    queue = queue.filter((command) => command.commandId !== FIRST);
  }
  await settleLateRead(() => {
    if (action === "redo") {
      balanceReads[0]?.reject(new Error("offline"));
    } else if (outcome === "sent") {
      running[0]?.resolve();
    } else {
      running[0]?.reject(new Error("failed"));
    }
  });
  await waitFor(() =>
    outcome === "sent"
      ? expect(cardOf(FIRST)).toBeNull()
      : expect(commandsOn(FIRST)).toBe(true)
  );
}

async function tapSignIn(commandId: string) {
  act(() => signInButton(commandId).focus());
  await settleLateRead(() => signInButton(commandId).click());
  dropFocus();
}

/** The sign-out stops at the work the device would lose, and the person keeps the session. */
async function stayConnected() {
  await settleLateRead(() =>
    signingOut.resolve({
      blocked: [
        {
          attention: { items: [], waitingBehind: 0 },
          label: "Loja do teste",
          pending: 1,
          reason: "offline",
          sending: 0,
          total: 1,
        },
      ],
      status: "blocked",
    })
  );
  await settleLateRead(() => byName("Ficar conectado").click());
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  running.length = 0;
  balanceReads.length = 0;
  signingOut = deferred<LogoutFlowResult>();
  logoutDependencies.mockResolvedValue({});
  flow.startLogout.mockImplementation(() => signingOut.promise);
  const hold = () => {
    const run = deferred();
    running.push(run);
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
  vi.resetAllMocks();
});

describe("Pendências: a command of one card ends after Sair e entrar de novo on the other", () => {
  it.each([
    ["resubmit", "sent", STOCK],
    ["resubmit", "failed", STOCK],
    ["discard", "sent", STOCK],
    ["discard", "failed", STOCK],
    ["redo", "failed", REVOKED],
  ] as const)(
    "does not take the focus back to the first card (%s, %s)",
    async (action, outcome, code) => {
      await mount(code, REVOKED);
      await startOnFirst(action);
      await tapSignIn(SECOND);

      await endFirst(action, outcome);

      expect(flow.startLogout).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(document.body);
    }
  );

  it("counts from the tap, before the sign-out turns the button off", async () => {
    logoutDependencies.mockReturnValue(new Promise(() => undefined));
    await mount(STOCK, REVOKED);
    await startOnFirst("resubmit");
    // a browser that does not focus a tapped button leaves the focus on the page
    await settleLateRead(() => signInButton(SECOND).click());

    await endFirst("resubmit", "sent");

    expect(signInButton(SECOND).disabled).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves the focus on Sair e entrar de novo after the person stays connected", async () => {
    await mount(STOCK, REVOKED);
    await startOnFirst("resubmit");
    await tapSignIn(SECOND);
    await stayConnected();
    expect(document.activeElement).toBe(signInButton(SECOND));

    await endFirst("resubmit", "sent");

    expect(document.activeElement).toBe(signInButton(SECOND));
  });

  it("gives the focus back to a command the person starts after it", async () => {
    await mount(STOCK, REVOKED);
    await tapSignIn(SECOND);
    await stayConnected();
    await startOnFirst("resubmit");

    await endFirst("resubmit", "failed");

    expect(cardOf(FIRST)?.contains(document.activeElement)).toBe(true);
  });
});

describe("Pendências: Sair e entrar de novo and the errors of the cards", () => {
  it("drops the error of its own card only", async () => {
    await mount(STOCK, OTHER_ACCOUNT);
    press(resubmitButton(FIRST));
    await settleLateRead(() => running[0]?.reject(new Error("failed")));
    await waitFor(() => expect(noticesOf(FIRST)).toEqual([RESUBMIT_FAILED]));
    press(buttonById(`attention-retry-${SECOND}`));
    await settleLateRead(() => running[1]?.reject(new Error("failed")));
    await waitFor(() => expect(noticesOf(SECOND)).toEqual([RESUBMIT_FAILED]));

    await tapSignIn(SECOND);

    expect(noticesOf(SECOND)).toEqual([]);
    expect(noticesOf(FIRST)).toEqual([RESUBMIT_FAILED]);
  });
});
