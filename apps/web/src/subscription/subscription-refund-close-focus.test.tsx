// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Connection } from "../lib/connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.fn();
const requestRefund = vi.fn();
const cancelRenewal = vi.fn();
const workerAnswers = vi.fn();
const connection = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { online: true };
  return {
    listeners,
    setOnline(online: boolean) {
      state.online = online;
      for (const listener of [...listeners]) {
        listener();
      }
    },
    state,
  };
});

vi.mock("../lib/connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/connection")>()),
  createConnection: () =>
    ({
      attach: () => () => undefined,
      fetch: vi.fn(),
      getSnapshot: () => ({
        since: 0,
        state: connection.state.online ? "online" : "offline",
      }),
      isOnline: () => connection.state.online,
      isServerFailing: () => false,
      mayRetryRead: () => true,
      probeNow: vi.fn(),
      subscribe: (listener: () => void) => {
        connection.listeners.add(listener);
        return () => {
          connection.listeners.delete(listener);
        };
      },
      takeRetryAfterMs: () => null,
    }) satisfies Connection,
}));
vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  workerAnswers: () => workerAnswers(),
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: {
      readPlan: (input: unknown, options: unknown) => readPlan(input, options),
      cancelRenewal: (input: unknown) => cancelRenewal(input),
      requestRefund: (input: unknown) => requestRefund(input),
    },
  },
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const START = new Date("2026-12-15T15:00:00.000Z").getTime();
const WINDOW_MS = 30_000;
const UNTIL = new Date(START + WINDOW_MS).toISOString();

const WITHIN_WINDOW = {
  accessEndsAt: null,
  cycleMonths: 1,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
  method: "card",
  nextCharge: { amount: "24.90", cycleMonths: 1, on: "2027-01-14" },
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [
      { amount: "24.90", cycleMonths: 1 },
      { amount: "249.00", cycleMonths: 12 },
    ],
  },
  recovery: null,
  refund: { amount: "24.90", until: UNTIL, via: "app" },
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "active",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 10 },
} as BillingPlanView;
const AFTER_WINDOW = {
  ...WITHIN_WINDOW,
  refund: null,
  refundWindowEndedOn: "2026-12-15",
} as BillingPlanView;

const REFUND_BUTTON = { name: "Desistir e receber o reembolso" };
const CANCEL_BUTTON = { name: "Cancelar a renovação" };
const KEEP_PRO = { name: "Continuar no Pro" };
const PAGE_TITLE = { level: 1, name: "Assinatura" };
const REQUESTED = /Pedimos o reembolso de/;

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(START),
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  readPlan.mockReset();
  requestRefund.mockReset();
  cancelRenewal.mockReset();
  workerAnswers.mockReset();
  workerAnswers.mockResolvedValue(true);
  connection.state.online = true;
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function screenTree() {
  return (
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
}

async function open(plan: BillingPlanView = WITHIN_WINDOW) {
  readPlan.mockResolvedValueOnce(plan);
  render(screenTree());
  await advance(0);
}

async function windowEnds(answer: Promise<BillingPlanView>) {
  readPlan.mockReturnValueOnce(answer);
  await advance(WINDOW_MS + 1000);
}

const CANCELLED = /Renovação cancelada/;
const CONFIRM_CANCEL = { name: "Confirmar o cancelamento" };
const AFTER_WINDOW_CANCELLED = { ...AFTER_WINDOW, renewalCancelled: true };
const WITHIN_WINDOW_CANCELLED = { ...WITHIN_WINDOW, renewalCancelled: true };

async function cancelRenewalInTheVisit() {
  fireEvent.click(screen.getByRole("button", CANCEL_BUTTON));
  await advance(0);
  cancelRenewal.mockResolvedValueOnce({
    accessEndsAt: null,
    result: "cancelled",
  });
  readPlan.mockResolvedValueOnce(WITHIN_WINDOW_CANCELLED);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", CONFIRM_CANCEL)
  );
  await advance(500);
  expect(screen.getByText(CANCELLED)).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
}

async function openRefundAndLetTheWindowEnd() {
  const button = screen.getByRole("button", REFUND_BUTTON);
  act(() => button.focus());
  fireEvent.click(button);
  await advance(0);
  act(() => screen.getByRole("button", KEEP_PRO).focus());
  await windowEnds(Promise.resolve(AFTER_WINDOW_CANCELLED));
  expect(screen.getByRole("dialog")).toBeTruthy();
}

describe("fechar a confirmação do reembolso com o prazo acabado, depois de outro comando na visita", () => {
  it("fechar sem confirmar leva o foco ao título", async () => {
    await open();
    await cancelRenewalInTheVisit();
    await openRefundAndLetTheWindowEnd();

    fireEvent.click(screen.getByRole("button", KEEP_PRO));
    await advance(500);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", REFUND_BUTTON)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("fechar por Escape leva o foco ao título", async () => {
    await open();
    await cancelRenewalInTheVisit();
    await openRefundAndLetTheWindowEnd();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await advance(500);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("fechar por clique fora leva o foco ao título", async () => {
    await open();
    await cancelRenewalInTheVisit();
    await openRefundAndLetTheWindowEnd();

    const backdrop = document.querySelector("[data-slot='dialog-overlay']");
    expect(backdrop).not.toBeNull();
    fireEvent.pointerDown(backdrop as Element);
    fireEvent.mouseDown(backdrop as Element);
    fireEvent.pointerUp(backdrop as Element);
    fireEvent.mouseUp(backdrop as Element);
    fireEvent.click(backdrop as Element);
    await advance(500);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("o reembolso confirmado leva o foco ao aviso do resultado", async () => {
    await open();
    await cancelRenewalInTheVisit();
    fireEvent.click(screen.getByRole("button", REFUND_BUTTON));
    await advance(0);
    requestRefund.mockResolvedValueOnce({
      amount: "24.90",
      result: "refund_requested",
    });
    readPlan.mockResolvedValueOnce({
      ...WITHIN_WINDOW_CANCELLED,
      refundPending: true,
    });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", REFUND_BUTTON)
    );
    await advance(500);

    const notice = screen.getByText(REQUESTED);
    expect(document.activeElement).toBe(notice.closest("[tabindex='-1']"));
    await advance(1000);
    expect(document.activeElement).toBe(notice.closest("[tabindex='-1']"));
  });

  it("com o botão do reembolso ainda na tela, fechar devolve o foco a ele", async () => {
    await open();
    await cancelRenewalInTheVisit();
    const button = screen.getByRole("button", REFUND_BUTTON);
    act(() => button.focus());
    fireEvent.click(button);
    await advance(0);

    fireEvent.click(screen.getByRole("button", KEEP_PRO));
    await advance(500);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", REFUND_BUTTON)
    );
  });
});

const RETRY_BUTTON = { name: "Tentar o reembolso de novo" };
const NOT_DONE = /Reembolso não concluído/;
const PENDING_WITHIN_WINDOW = { ...WITHIN_WINDOW, refundPending: true };
const PENDING_AFTER_WINDOW = { ...AFTER_WINDOW, refundPending: true };

async function refundNotDoneInTheVisit() {
  fireEvent.click(screen.getByRole("button", REFUND_BUTTON));
  await advance(0);
  requestRefund.mockResolvedValueOnce({ result: "refund_pending" });
  readPlan.mockResolvedValueOnce(PENDING_WITHIN_WINDOW);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", REFUND_BUTTON)
  );
  await advance(500);
  expect(screen.getByText(NOT_DONE)).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
}

async function openRetryFromTheNotice() {
  const retry = screen.getByRole("button", RETRY_BUTTON);
  act(() => retry.focus());
  fireEvent.click(retry);
  await advance(0);
  expect(screen.getByRole("dialog")).toBeTruthy();
  act(() => screen.getByRole("button", KEEP_PRO).focus());
}

async function connectionComesBackWith(plan: BillingPlanView) {
  act(() => connection.setOnline(false));
  await advance(0);
  readPlan.mockResolvedValueOnce(plan);
  act(() => connection.setOnline(true));
  await advance(500);
}

describe("reabrir o reembolso pelo aviso, com o resultado de reembolso não concluído da visita", () => {
  it("com o prazo acabado enquanto a confirmação está aberta, fechar sem confirmar leva o foco ao título", async () => {
    await open();
    await refundNotDoneInTheVisit();
    await openRetryFromTheNotice();
    await connectionComesBackWith(PENDING_AFTER_WINDOW);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByRole("button", RETRY_BUTTON)).toBeNull();

    fireEvent.click(screen.getByRole("button", KEEP_PRO));
    await advance(500);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("com o prazo correndo e o botão do aviso na tela, fechar sem confirmar devolve o foco a ele", async () => {
    await open();
    await refundNotDoneInTheVisit();
    await openRetryFromTheNotice();

    fireEvent.click(screen.getByRole("button", KEEP_PRO));
    await advance(500);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", RETRY_BUTTON)
    );
  });
});
