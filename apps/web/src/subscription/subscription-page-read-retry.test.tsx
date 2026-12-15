// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { BillingPlanView } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { SubscriptionPage } from "./subscription-page";
import { OWNER_ONLY_TEXT } from "./subscription-model";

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
const NO_ANSWER = "O Polaris não respondeu. Nada mudou no seu plano.";
const FIRST_WAIT_MS = 1900;
const SECOND_WAIT_MS = 5000;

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
const refused = () =>
  new ORPCError("FORBIDDEN", {
    data: { reason: "billing_manage_required" },
    status: 403,
  });

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function open() {
  return render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-15T15:00:00.000Z"),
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

describe("a Assinatura tenta de novo a leitura do plano antes de mostrar erro", () => {
  it("a primeira leitura falha de forma passageira, a segunda responde e nenhum alerta aparece", async () => {
    readPlan.mockRejectedValueOnce(noAnswer()).mockResolvedValue(PLAN);
    open();
    await advance(0);
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();

    await advance(FIRST_WAIT_MS);

    expect(readPlan).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Plano Free")).toBeTruthy();
  });

  it("três falhas seguidas mostram o alerta com Tentar novamente, depois de exatamente três chamadas", async () => {
    readPlan.mockRejectedValue(noAnswer());
    open();
    await advance(0);
    await advance(FIRST_WAIT_MS);
    await advance(SECOND_WAIT_MS);
    await advance(10_000);

    expect(readPlan).toHaveBeenCalledTimes(3);
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    expect(screen.getByText(NO_ANSWER)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
  });

  it("a recusa definitiva faz uma chamada só e o erro aparece na hora", async () => {
    readPlan.mockRejectedValue(refused());
    open();
    await advance(0);

    expect(readPlan).toHaveBeenCalledTimes(1);
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    expect(screen.getByText(OWNER_ONLY_TEXT)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();

    await advance(20_000);
    expect(readPlan).toHaveBeenCalledTimes(1);
  });

  it("sair da tela durante a espera não faz chamada nenhuma a mais", async () => {
    readPlan.mockRejectedValue(noAnswer());
    const view = open();
    await advance(0);
    expect(readPlan).toHaveBeenCalledTimes(1);

    view.unmount();
    await advance(30_000);

    expect(readPlan).toHaveBeenCalledTimes(1);
  });
});
