// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.fn();
const connection = vi.hoisted((): { onReturn: () => void } => ({
  onReturn: () => undefined,
}));
const declared = vi.hoisted(() => ({ forms: [] as boolean[] }));

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../app-shell/connection-required-notice", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../app-shell/connection-required-notice")
  >()),
  useConnectionNoticeForm: (form: boolean) => {
    declared.forms.push(form);
  },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    connection.onReturn = onReturn;
    return true;
  },
  workerAnswers: () => Promise.resolve(false),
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

const FREE = {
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
  state: "free",
  trialAvailable: true,
  usage: { goals: 1, images: 12, variants: 10 },
} as BillingPlanView;
const TRIALING = {
  ...FREE,
  cycleMonths: 1,
  method: "card",
  state: "trialing",
  trialAvailable: false,
} as BillingPlanView;

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

async function open() {
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await flush();
}

async function connectionReturns() {
  act(() => connection.onReturn());
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-15T15:00:00.000Z"),
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  readPlan.mockReset();
  declared.forms = [];
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a Assinatura com duas leituras do plano e a volta da conexão", () => {
  it("a resposta atrasada de uma leitura antiga não troca o plano que a mais nova mostrou", async () => {
    let answerOld: (plan: BillingPlanView) => void = () => undefined;
    readPlan.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerOld = resolve;
        })
    );
    readPlan.mockResolvedValue(TRIALING);
    await open();
    await connectionReturns();
    expect(screen.getByText("Pro, em teste")).toBeTruthy();

    await act(async () => {
      answerOld(FREE);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText("Pro, em teste")).toBeTruthy();
    expect(screen.queryByText("Plano Free")).toBeNull();
  });

  it("depois de ler o plano na volta da conexão, a tela volta a avisar que guarda o que for digitado", async () => {
    readPlan.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    readPlan.mockResolvedValue(FREE);
    await open();
    expect(declared.forms.at(-1)).toBe(false);

    await connectionReturns();

    expect(screen.getByText("Plano Free")).toBeTruthy();
    expect(declared.forms.at(-1)).toBe(true);
  });
});
