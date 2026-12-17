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
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.fn();
const requestRefund = vi.fn();
const workerAnswers = vi.fn();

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
  workerAnswers.mockReset();
  workerAnswers.mockResolvedValue(true);
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function open(plan: BillingPlanView = WITHIN_WINDOW) {
  readPlan.mockResolvedValueOnce(plan);
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await advance(0);
}

async function windowEnds(answer: Promise<BillingPlanView>) {
  readPlan.mockReturnValueOnce(answer);
  await advance(WINDOW_MS + 1000);
}

describe("o prazo de desistência acaba com a tela aberta", () => {
  it("com o foco no botão do reembolso, o foco vai ao título da tela", async () => {
    await open();
    const button = screen.getByRole("button", REFUND_BUTTON);
    act(() => button.focus());
    expect(document.activeElement).toBe(button);

    await windowEnds(Promise.resolve(AFTER_WINDOW));

    expect(screen.queryByRole("button", REFUND_BUTTON)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("com a confirmação aberta, o foco fica nela e, ao fechar sem confirmar, vai ao título", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", REFUND_BUTTON));
    await advance(0);
    const keep = screen.getByRole("button", KEEP_PRO);
    act(() => keep.focus());

    await windowEnds(Promise.resolve(AFTER_WINDOW));

    expect(screen.queryAllByRole("button", REFUND_BUTTON)).toHaveLength(1);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(
      true
    );

    fireEvent.click(screen.getByRole("button", KEEP_PRO));
    await advance(500);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", REFUND_BUTTON)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("sem outro botão na tela, fechar a confirmação sem confirmar também leva o foco ao título", async () => {
    await open({ ...WITHIN_WINDOW, renewalCancelled: true });
    expect(screen.queryByRole("button", CANCEL_BUTTON)).toBeNull();
    fireEvent.click(screen.getByRole("button", REFUND_BUTTON));
    await advance(0);
    act(() => screen.getByRole("button", KEEP_PRO).focus());

    await windowEnds(
      Promise.resolve({ ...AFTER_WINDOW, renewalCancelled: true })
    );
    fireEvent.click(screen.getByRole("button", KEEP_PRO));
    await advance(500);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("depois de um reembolso pedido, o foco continua no aviso do resultado", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", REFUND_BUTTON));
    await advance(0);
    requestRefund.mockResolvedValueOnce({
      amount: "24.90",
      result: "refund_requested",
    });
    readPlan.mockResolvedValueOnce({ ...WITHIN_WINDOW, refundPending: true });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", REFUND_BUTTON)
    );
    await advance(500);

    const notice = screen.getByText(REQUESTED);
    expect(document.activeElement).toBe(notice.closest("[tabindex='-1']"));
    await advance(1000);
    expect(document.activeElement).toBe(notice.closest("[tabindex='-1']"));
  });

  it("quem está em Cancelar a renovação fica onde está", async () => {
    await open();
    const cancel = screen.getByRole("button", CANCEL_BUTTON);
    act(() => cancel.focus());

    await windowEnds(Promise.resolve(AFTER_WINDOW));

    expect(screen.queryByRole("button", REFUND_BUTTON)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", CANCEL_BUTTON)
    );
  });

  it("a releitura que falha deixa o botão e o foco como estavam", async () => {
    await open();
    const button = screen.getByRole("button", REFUND_BUTTON);
    act(() => button.focus());

    readPlan.mockRejectedValueOnce(new Error("sem rede"));
    await advance(WINDOW_MS + 1000);

    expect(screen.getByRole("button", REFUND_BUTTON)).toBe(button);
    expect(document.activeElement).toBe(button);
  });
});
