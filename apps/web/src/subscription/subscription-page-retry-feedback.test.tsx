// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.fn();

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  workerAnswers: () => Promise.resolve(true),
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
const LOAD_ERROR = "A assinatura não carregou.";
const LOADING = "Carregando a assinatura…";
const RETRY = { name: "Tentar novamente" };

const PLAN = {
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

const noAnswer = () => new TypeError("Failed to fetch");

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function openWithThreeFailures() {
  readPlan.mockRejectedValue(noAnswer());
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await advance(0);
  await advance(1900);
  await advance(5000);
  await advance(10_000);
  expect(readPlan).toHaveBeenCalledTimes(3);
  expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
  readPlan.mockClear();
}

const START = new Date("2026-12-15T15:00:00.000Z").getTime();
let started = 0;

beforeEach(() => {
  // the retry budget of the tab (8 in 10 s) is module state: each test starts a minute after the one before
  started += 1;
  vi.useFakeTimers({
    now: new Date(START + started * 60_000),
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  readPlan.mockReset();
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o toque em Tentar novamente na Assinatura mostra que está lendo", () => {
  it("o erro sai na hora, o carregando aparece e um segundo toque não abre outra leitura", async () => {
    await openWithThreeFailures();
    const retry = screen.getByRole("button", RETRY);

    act(() => {
      retry.click();
      retry.click();
    });

    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(screen.queryByRole("button", RETRY)).toBeNull();
    expect(screen.getByText(LOADING)).toBeTruthy();
    expect(readPlan).toHaveBeenCalledTimes(1);
  });

  it("três falhas de novo: o erro volta com Tentar novamente e sem o carregando", async () => {
    await openWithThreeFailures();

    act(() => {
      screen.getByRole("button", RETRY).click();
    });
    await advance(1900);
    await advance(5000);
    await advance(10_000);

    expect(readPlan).toHaveBeenCalledTimes(3);
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    expect(screen.getByRole("button", RETRY)).toBeTruthy();
    expect(screen.queryByText(LOADING)).toBeNull();
  });

  it("resposta boa: o plano aparece e o carregando sai", async () => {
    await openWithThreeFailures();
    readPlan.mockResolvedValue(PLAN);

    act(() => {
      screen.getByRole("button", RETRY).click();
    });
    await advance(0);

    expect(screen.getByText("Plano Free")).toBeTruthy();
    expect(screen.queryByText(LOADING)).toBeNull();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("a releitura automática de um plano já lido não mostra o carregando", async () => {
    const waiting = { ...PLAN, state: "trial_setup" } as BillingPlanView;
    readPlan.mockResolvedValue(waiting);
    render(
      <StaticOrganizationProvider
        billingSelfService
        organization={ORGANIZATION}
      >
        <SubscriptionPage />
      </StaticOrganizationProvider>
    );
    await advance(0);
    expect(screen.queryByText(LOADING)).toBeNull();
    const before = readPlan.mock.calls.length;

    await advance(5000);

    expect(readPlan.mock.calls.length).toBeGreaterThan(before);
    expect(screen.queryByText(LOADING)).toBeNull();
  });

  it("com o plano já lido e o erro na tela, o erro fica e o botão diz que está lendo", async () => {
    const waiting = { ...PLAN, state: "trial_setup" } as BillingPlanView;
    readPlan.mockResolvedValueOnce(waiting).mockRejectedValue(noAnswer());
    render(
      <StaticOrganizationProvider
        billingSelfService
        organization={ORGANIZATION}
      >
        <SubscriptionPage />
      </StaticOrganizationProvider>
    );
    await advance(0);
    await advance(5000);
    await advance(1900);
    await advance(5000);
    await advance(10_000);
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    readPlan.mockClear();
    readPlan.mockReturnValue(new Promise(() => undefined));
    const retry = screen.getByRole("button", RETRY);

    act(() => {
      retry.click();
    });
    act(() => {
      retry.click();
    });

    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    expect(retry.getAttribute("aria-busy")).toBe("true");
    expect(retry.getAttribute("aria-disabled")).toBe("true");
    expect(readPlan).toHaveBeenCalledTimes(1);
  });
});
