// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { REREAD_EVERY_MS, REREAD_FOR_MS } from "./subscription-model";
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.fn();
const connection = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  online: true,
}));

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () =>
    useSyncExternalStore(
      (listener) => {
        connection.listeners.add(listener);
        return () => connection.listeners.delete(listener);
      },
      () => connection.online
    ),
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: {
      readPlan: (input: unknown, options: unknown) => readPlan(input, options),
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
const DAY_MS = 24 * 60 * 60 * 1000;
const UNCONFIRMED =
  "Ainda não recebemos a confirmação. Ela pode demorar alguns minutos.";
const READS_UNTIL_GIVING_UP = REREAD_FOR_MS / REREAD_EVERY_MS;

const WAITING = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 30, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [{ amount: "24.90", cycleMonths: 1 }],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "trial_setup",
  trialAvailable: true,
  usage: { goals: 1, images: 12, variants: 10 },
} as BillingPlanView;

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

// each answer is a new object, as from the server: it is what schedules the next read
async function open(plan: BillingPlanView) {
  readPlan.mockImplementation(() => Promise.resolve({ ...plan }));
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await advance(0);
}

/** One `act` per read: React schedules the next one only when the `act` of the answer ends. */
async function reads(count: number): Promise<void> {
  if (count === 0) {
    return;
  }
  await advance(REREAD_EVERY_MS);
  await reads(count - 1);
}

function setOnline(online: boolean) {
  act(() => {
    connection.online = online;
    for (const listener of connection.listeners) {
      listener();
    }
  });
}

beforeEach(() => {
  vi.useFakeTimers({
    now: START,
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  readPlan.mockReset();
  connection.online = true;
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o relógio da espera pelo provedor na Assinatura", () => {
  it("aos 2 minutos exatos para de reler sozinha e oferece Atualizar", async () => {
    await open(WAITING);

    await reads(READS_UNTIL_GIVING_UP);

    expect(screen.getByText(UNCONFIRMED)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Atualizar" })).toBeTruthy();
    await reads(2);
    expect(readPlan).toHaveBeenCalledTimes(1 + READS_UNTIL_GIVING_UP);
  });

  it("Atualizar recomeça os 2 minutos de releitura", async () => {
    await open(WAITING);
    await reads(READS_UNTIL_GIVING_UP);
    readPlan.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    await advance(0);
    await reads(READS_UNTIL_GIVING_UP - 1);

    expect(screen.queryByText(UNCONFIRMED)).toBeNull();
    await reads(1);
    expect(screen.getByText(UNCONFIRMED)).toBeTruthy();
    expect(readPlan).toHaveBeenCalledTimes(1 + READS_UNTIL_GIVING_UP);
  });

  it("sem conexão, a espera não pede o plano", async () => {
    await open(WAITING);

    setOnline(false);
    await reads(3);

    expect(readPlan).toHaveBeenCalledTimes(1);
  });

  it("com o relógio do aparelho muito atrasado, o fim da janela de reembolso não faz reler o plano em seguida", async () => {
    await open({
      ...WAITING,
      cycleMonths: 12,
      method: "card",
      refund: {
        amount: "249.00",
        until: new Date(START + 40 * DAY_MS).toISOString(),
        via: "app",
      },
      state: "active",
      trialAvailable: false,
    } as BillingPlanView);

    await reads(2);

    expect(readPlan).toHaveBeenCalledTimes(1);
  });
});
