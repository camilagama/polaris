// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

const discard = vi.hoisted(() => vi.fn());
const resubmit = vi.hoisted(() => vi.fn());

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances: vi.fn() } },
}));
vi.mock("../../app-shell/address", () => ({ navigateInApp: vi.fn() }));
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
const MUG = uuid(10);
const NAMESPACE = uuid(3) as NamespaceKey;
const FIRST = uuid(500);
const SECOND = uuid(501);
const SAO_PAULO = "America/Sao_Paulo";
const NOW = new Date("2026-11-11T15:00:00.000Z");
const RESUBMIT_BUTTON = /Reenviar venda/;
const DETAILS_LABEL = /Detalhes/;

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

let queue: OutboxCommand[] = [];
let readFails = false;
const outbox = {
  snapshot: () =>
    readFails
      ? Promise.reject(new Error("read failed"))
      : Promise.resolve({ commands: [...queue] }),
} as unknown as Outbox;

function deferred() {
  let resolve: () => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const runtime = {
  context: () => ({ lease: "lease", outbox }),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: () => () => undefined,
  syncNow: () => Promise.resolve(),
};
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

function mount() {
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
}

const cards = () =>
  Array.from(document.querySelectorAll<HTMLElement>("li[data-cause]"));

async function ready(count: number) {
  await waitFor(() => expect(cards()).toHaveLength(count));
}

/**
 * What a browser does when the button that has the focus is disabled: the focus falls on the body. happy-dom keeps the
 * focus on a disabled button and ignores `blur()` on it, so the button is enabled for the instant of the blur.
 */
function dropFocus() {
  act(() => {
    const active = document.activeElement;
    if (active instanceof HTMLButtonElement && active.disabled) {
      active.disabled = false;
      active.blur();
      active.disabled = true;
    } else if (active instanceof HTMLElement) {
      active.blur();
    }
  });
  expect(document.activeElement).toBe(document.body);
}

async function confirmDiscardOf(card: HTMLElement) {
  const user = userEvent.setup();
  const open = card.querySelector<HTMLElement>('[id^="attention-discard-"]');
  if (!open) {
    throw new Error("no discard button");
  }
  await user.click(open);
  const confirm = await screen.findByRole("button", {
    name: "Confirmar descarte",
  });
  await user.click(confirm);
}

async function pressIn(card: HTMLElement, name: RegExp) {
  const user = userEvent.setup();
  const button = Array.from(card.querySelectorAll("button")).find((candidate) =>
    name.test(candidate.textContent ?? "")
  );
  if (!button) {
    throw new Error(`no button ${name}`);
  }
  await user.click(button);
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  readFails = false;
  queue = [
    refusedSale(FIRST, 1, "insufficient_stock"),
    refusedSale(SECOND, 2, "insufficient_stock"),
  ];
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  discard.mockReset();
  resubmit.mockReset();
});

const buttonOf = (card: HTMLElement, prefix: string) =>
  card.querySelector<HTMLButtonElement>(`button[id^="${prefix}"]`);

const detailsOf = (card: HTMLElement) =>
  Array.from(card.querySelectorAll("button")).find((button) =>
    DETAILS_LABEL.test(button.getAttribute("aria-label") ?? "")
  );

const sessionChanged = (commandId: string) => {
  queue = queue.map((command) =>
    command.commandId === commandId
      ? {
          ...command,
          rejection: {
            at: "2026-11-10T21:00:00.000Z",
            code: "session_changed",
          },
        }
      : command
  );
};

describe("Pendências when the read after a command does not settle the screen", () => {
  it("puts the focus back on the discard button when the discard worked and the queue could not be read", async () => {
    const running = deferred();
    discard.mockReturnValue(running.promise);
    mount();
    await ready(2);

    await confirmDiscardOf(cards()[0] as HTMLElement);
    dropFocus();
    readFails = true;
    running.resolve();

    await waitFor(() => {
      const button = buttonOf(cards()[0] as HTMLElement, "attention-discard-");
      expect(button).not.toBeNull();
      expect(button?.disabled).toBe(false);
      expect(document.activeElement).toBe(button);
    });
  });

  it("puts the focus back on the resubmit button when the resubmission worked and the queue could not be read", async () => {
    const running = deferred();
    resubmit.mockReturnValue(running.promise);
    mount();
    await ready(2);

    await pressIn(cards()[0] as HTMLElement, RESUBMIT_BUTTON);
    dropFocus();
    readFails = true;
    running.resolve();

    await waitFor(() => {
      const button = buttonOf(cards()[0] as HTMLElement, "attention-resubmit-");
      expect(button?.disabled).toBe(false);
      expect(document.activeElement).toBe(button);
    });
  });

  it("puts the focus on a button of the same card when the card comes back with other actions", async () => {
    const running = deferred();
    resubmit.mockReturnValue(running.promise);
    mount();
    await ready(2);

    await pressIn(cards()[0] as HTMLElement, RESUBMIT_BUTTON);
    dropFocus();
    sessionChanged(FIRST);
    running.resolve();

    await waitFor(() =>
      expect(
        buttonOf(cards()[0] as HTMLElement, "attention-sign-in-")
      ).not.toBeNull()
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        buttonOf(cards()[0] as HTMLElement, "attention-sign-in-")
      )
    );
    expect(
      buttonOf(cards()[0] as HTMLElement, "attention-resubmit-")
    ).toBeNull();
  });

  it("leaves the focus where the person went when the queue could not be read", async () => {
    const running = deferred();
    resubmit.mockReturnValue(running.promise);
    mount();
    await ready(2);
    const elsewhere = detailsOf(cards()[1] as HTMLElement);

    await pressIn(cards()[0] as HTMLElement, RESUBMIT_BUTTON);
    dropFocus();
    act(() => elsewhere?.focus());
    readFails = true;
    running.resolve();

    await waitFor(() =>
      expect(
        buttonOf(cards()[0] as HTMLElement, "attention-resubmit-")?.disabled
      ).toBe(false)
    );
    await act(async () => undefined);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("leaves the focus where the person went when the card comes back with other actions", async () => {
    const running = deferred();
    resubmit.mockReturnValue(running.promise);
    mount();
    await ready(2);
    const elsewhere = detailsOf(cards()[1] as HTMLElement);

    await pressIn(cards()[0] as HTMLElement, RESUBMIT_BUTTON);
    dropFocus();
    act(() => elsewhere?.focus());
    sessionChanged(FIRST);
    running.resolve();

    await waitFor(() =>
      expect(
        buttonOf(cards()[0] as HTMLElement, "attention-sign-in-")
      ).not.toBeNull()
    );
    await act(async () => undefined);
    expect(document.activeElement).toBe(elsewhere);
  });
});
