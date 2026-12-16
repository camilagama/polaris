// @vitest-environment happy-dom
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

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances } },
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
const TITLE = "Pendências";
const RESUBMIT_BUTTON = /Reenviar venda/;
const REDO_BUTTON = /Refazer esta venda/;
const DETAILS_LABEL = /Detalhes/;
const NO_PENDING = "Nenhuma pendência de envio.";
const DISCARD_FAILED = "Não foi possível descartar. Tente novamente.";
const RESUBMIT_FAILED = "Não foi possível reenviar. Tente novamente.";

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
const outbox = {
  snapshot: () => Promise.resolve({ commands: [...queue] }),
} as unknown as Outbox;

const leave = (commandId: string) => {
  queue = queue.filter((command) => command.commandId !== commandId);
};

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
const title = () => screen.getByRole("heading", { level: 1, name: TITLE });
const noticeOf = (card: HTMLElement) =>
  card.querySelector<HTMLElement>('[role="alert"]');

async function ready(count: number) {
  await waitFor(() => expect(cards()).toHaveLength(count));
}

/**
 * What a browser does when the button that has the focus is disabled or removed: the focus falls on the body. happy-dom keeps
 * the focus on a disabled button and ignores `blur()` on it, so the button is enabled for the instant of the blur.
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
  const inCard = (name: RegExp | string) => ({ name });
  const open = card.querySelector<HTMLElement>('[id^="attention-discard-"]');
  if (!open) {
    throw new Error("no discard button");
  }
  await user.click(open);
  const confirm = await screen.findByRole(
    "button",
    inCard("Confirmar descarte")
  );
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
  queue = [
    refusedSale(FIRST, 1, "insufficient_stock"),
    refusedSale(SECOND, 2, "insufficient_stock"),
  ];
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  listBalances.mockReset();
  discard.mockReset();
  resubmit.mockReset();
});

describe("Pendências after a command ends", () => {
  it("puts the focus on the title when a discard confirmed in the card leaves another card", async () => {
    const running = deferred();
    discard.mockReturnValue(running.promise);
    mount();
    await ready(2);

    await confirmDiscardOf(cards()[0] as HTMLElement);
    dropFocus();
    leave(FIRST);
    running.resolve();

    await waitFor(() => expect(cards()).toHaveLength(1));
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });

  it("puts the focus on the title when a resubmission leaves another card", async () => {
    const running = deferred();
    resubmit.mockReturnValue(running.promise);
    mount();
    await ready(2);

    await pressIn(cards()[0] as HTMLElement, RESUBMIT_BUTTON);
    dropFocus();
    leave(FIRST);
    running.resolve();

    await waitFor(() => expect(cards()).toHaveLength(1));
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });

  it("puts the focus on the title when the last card is discarded, with the empty state on screen", async () => {
    queue = [refusedSale(FIRST, 1, "insufficient_stock")];
    const running = deferred();
    discard.mockReturnValue(running.promise);
    mount();
    await ready(1);

    await confirmDiscardOf(cards()[0] as HTMLElement);
    dropFocus();
    leave(FIRST);
    running.resolve();

    expect(await screen.findByText(NO_PENDING)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });

  it("puts the focus on the notice of the card when the discard fails", async () => {
    const running = deferred();
    discard.mockReturnValue(running.promise);
    mount();
    await ready(2);

    await confirmDiscardOf(cards()[1] as HTMLElement);
    dropFocus();
    running.reject(new Error("failed"));

    const notice = await screen.findByText(DISCARD_FAILED);
    await waitFor(() =>
      expect(document.activeElement).toBe(notice.closest('[role="alert"]'))
    );
    expect(noticeOf(cards()[1] as HTMLElement)).toBe(document.activeElement);
    expect(noticeOf(cards()[0] as HTMLElement)).toBeNull();
  });

  it("puts the focus on the notice of the card when the resubmission fails", async () => {
    const running = deferred();
    resubmit.mockReturnValue(running.promise);
    mount();
    await ready(2);

    await pressIn(cards()[1] as HTMLElement, RESUBMIT_BUTTON);
    dropFocus();
    running.reject(new Error("failed"));

    await screen.findByText(RESUBMIT_FAILED);
    await waitFor(() =>
      expect(document.activeElement).toBe(noticeOf(cards()[1] as HTMLElement))
    );
    expect(noticeOf(cards()[0] as HTMLElement)).toBeNull();
  });

  it("puts the focus on the notice of the card when Refazer esta venda says why it could not", async () => {
    queue = [
      refusedSale(FIRST, 1, "authorization_revoked"),
      refusedSale(SECOND, 2, "authorization_revoked"),
    ];
    const reading = deferred();
    listBalances.mockImplementation(() =>
      reading.promise.then(() => ({ entries: [] }))
    );
    mount();
    await ready(2);

    await pressIn(cards()[1] as HTMLElement, REDO_BUTTON);
    await waitFor(() => expect(listBalances).toHaveBeenCalledTimes(1));
    dropFocus();
    reading.resolve();

    await waitFor(() =>
      expect(noticeOf(cards()[1] as HTMLElement)).not.toBeNull()
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(noticeOf(cards()[1] as HTMLElement))
    );
    expect(noticeOf(cards()[0] as HTMLElement)).toBeNull();
  });

  it("puts the focus back on the button when the card stays and says nothing", async () => {
    const running = deferred();
    resubmit.mockReturnValue(running.promise);
    mount();
    await ready(2);

    await pressIn(cards()[0] as HTMLElement, RESUBMIT_BUTTON);
    dropFocus();
    running.resolve();

    await waitFor(() => {
      const button = (cards()[0] as HTMLElement).querySelector(
        '[id^="attention-resubmit-"]'
      );
      expect(button).not.toBeNull();
      expect(document.activeElement).toBe(button);
    });
  });

  it("puts the focus back on the discard button when the discard ends well, the card stays and says nothing", async () => {
    const running = deferred();
    discard.mockReturnValue(running.promise);
    mount();
    await ready(2);

    await confirmDiscardOf(cards()[0] as HTMLElement);
    dropFocus();
    running.resolve();

    await waitFor(() => {
      const button = (cards()[0] as HTMLElement).querySelector<HTMLElement>(
        '[id^="attention-discard-"]'
      );
      expect(button).not.toBeNull();
      expect(document.activeElement).toBe(button);
    });
    expect(discard).toHaveBeenCalledTimes(1);
    expect(cards()).toHaveLength(2);
    expect(noticeOf(cards()[0] as HTMLElement)).toBeNull();
  });

  it("leaves the focus where the person went while the command ran, on success", async () => {
    const running = deferred();
    discard.mockReturnValue(running.promise);
    mount();
    await ready(2);
    const elsewhere = Array.from(
      (cards()[1] as HTMLElement).querySelectorAll("button")
    ).find((button) =>
      DETAILS_LABEL.test(button.getAttribute("aria-label") ?? "")
    );

    await confirmDiscardOf(cards()[0] as HTMLElement);
    dropFocus();
    act(() => elsewhere?.focus());
    leave(FIRST);
    running.resolve();

    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(document.activeElement).toBe(elsewhere);
  });

  it("leaves the focus where the person went while the command ran, on failure", async () => {
    const running = deferred();
    resubmit.mockReturnValue(running.promise);
    mount();
    await ready(2);
    const elsewhere = Array.from(
      (cards()[1] as HTMLElement).querySelectorAll("button")
    ).find((button) =>
      DETAILS_LABEL.test(button.getAttribute("aria-label") ?? "")
    );

    await pressIn(cards()[0] as HTMLElement, RESUBMIT_BUTTON);
    dropFocus();
    act(() => elsewhere?.focus());
    running.reject(new Error("failed"));

    await screen.findByText(RESUBMIT_FAILED);
    await waitFor(() => {
      const pressed = (
        cards()[0] as HTMLElement
      ).querySelector<HTMLButtonElement>('[id^="attention-resubmit-"]');
      expect(pressed?.disabled).toBe(false);
    });
    expect(document.activeElement).toBe(elsewhere);
  });
});
