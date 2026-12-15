// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { BillingPlanView } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { SubscriptionPage } from "./subscription-page";
import { REREAD_EVERY_MS } from "./subscription-model";

const readPlan = vi.fn();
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
const TITLE = { level: 1, name: "Assinatura" };
const WAITING_CARD = "Escolher outra forma de pagamento";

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
const WAITING = { ...PLAN, state: "trial_setup" } as BillingPlanView;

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

interface Deferred {
  fail: (error?: unknown) => Promise<void>;
  succeed: (plan: BillingPlanView) => Promise<void>;
}

function pendingRead(): Deferred {
  let settle:
    | {
        fail: (error: unknown) => void;
        succeed: (plan: BillingPlanView) => void;
      }
    | undefined;
  readPlan.mockImplementationOnce(
    () =>
      new Promise<BillingPlanView>((resolve, reject) => {
        settle = {
          fail: reject,
          succeed: resolve,
        };
      })
  );
  return {
    fail: async (error = noAnswer()) => {
      settle?.fail(error);
      await advance(0);
    },
    succeed: async (plan) => {
      settle?.succeed(plan);
      await advance(0);
    },
  };
}

function open() {
  return render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
}

function holdFocus(control: HTMLElement) {
  control.focus();
  fireEvent.focus(control);
}

async function openWithoutPlan() {
  readPlan.mockRejectedValueOnce(noAnswer());
  open();
  await advance(0);
  expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
  expect(document.activeElement).toBe(document.body);
}

async function openWithPlanAndError() {
  readPlan.mockResolvedValueOnce(WAITING).mockRejectedValueOnce(noAnswer());
  open();
  await advance(0);
  await advance(REREAD_EVERY_MS);
  expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
  expect(screen.getByText(WAITING_CARD)).toBeTruthy();
  expect(document.activeElement).toBe(document.body);
}

const START = new Date("2026-12-15T15:00:00.000Z").getTime();
let started = 0;

beforeEach(() => {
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
  workerAnswers.mockReset();
  workerAnswers.mockResolvedValue(true);
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o foco do aviso de falha na leitura da Assinatura, sem plano lido", () => {
  it("vai ao título já durante a leitura e fica lá quando o plano aparece", async () => {
    await openWithoutPlan();
    const second = pendingRead();
    const retry = screen.getByRole("button", RETRY);
    holdFocus(retry);

    fireEvent.click(retry);
    await advance(0);

    expect(screen.getByText(LOADING)).toBeTruthy();
    expect(screen.queryByRole("button", RETRY)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
    await second.succeed(PLAN);
    expect(screen.getByText("Plano Free")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });

  it("depois de nova falha, uma nova tentativa leva o foco ao título outra vez", async () => {
    await openWithoutPlan();
    const second = pendingRead();
    const third = pendingRead();
    const firstRetry = screen.getByRole("button", RETRY);
    holdFocus(firstRetry);
    fireEvent.click(firstRetry);
    await advance(0);
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));

    await second.fail();
    const secondRetry = screen.getByRole("button", RETRY);
    holdFocus(secondRetry);
    expect(document.activeElement).toBe(secondRetry);
    fireEvent.click(secondRetry);
    await advance(0);

    expect(screen.queryByRole("button", RETRY)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
    await third.succeed(PLAN);
    expect(screen.getByText("Plano Free")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });

  it("não mexe no foco de quem já foi a outro controle antes de o aviso sair", async () => {
    await openWithoutPlan();
    const second = pendingRead();
    const retry = screen.getByRole("button", RETRY);
    holdFocus(retry);
    const other = document.createElement("button");
    document.body.append(other);
    other.focus();

    fireEvent.click(retry);
    await advance(0);
    expect(document.activeElement).toBe(other);
    await second.succeed(PLAN);

    expect(document.activeElement).toBe(other);
    other.remove();
  });
});

describe("o foco do aviso de falha na leitura da Assinatura, com plano lido", () => {
  it("o foco fica no botão enquanto lê e vai ao título quando o aviso sai", async () => {
    await openWithPlanAndError();
    const second = pendingRead();
    const retry = screen.getByRole("button", RETRY);
    holdFocus(retry);

    fireEvent.click(retry);
    await advance(0);

    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    expect(document.activeElement).toBe(retry);
    await second.succeed(WAITING);
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });

  it("se a leitura falha de novo, o aviso e o foco no botão continuam", async () => {
    await openWithPlanAndError();
    const second = pendingRead();
    const retry = screen.getByRole("button", RETRY);
    holdFocus(retry);

    fireEvent.click(retry);
    await advance(0);
    await second.fail();

    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", RETRY));
  });

  it("não mexe no foco de quem já foi a outro controle antes de o aviso sair", async () => {
    await openWithPlanAndError();
    const second = pendingRead();
    const retry = screen.getByRole("button", RETRY);
    holdFocus(retry);
    const other = document.createElement("button");
    document.body.append(other);
    other.focus();

    fireEvent.click(retry);
    await advance(0);
    await second.succeed(WAITING);

    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(document.activeElement).toBe(other);
    other.remove();
  });
});

describe("o aviso que sai sem a leitura dar certo", () => {
  it("a recusa que não aceita nova tentativa tira o botão e leva o foco ao título", async () => {
    await openWithPlanAndError();
    const second = pendingRead();
    const retry = screen.getByRole("button", RETRY);
    holdFocus(retry);
    fireEvent.click(retry);
    await advance(0);
    expect(document.activeElement).toBe(retry);

    await second.fail(refused());

    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    expect(screen.queryByRole("button", RETRY)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });

  it("a falha de conexão sem resposta do servidor tira o aviso e leva o foco ao título", async () => {
    await openWithPlanAndError();
    const second = pendingRead();
    const retry = screen.getByRole("button", RETRY);
    holdFocus(retry);
    fireEvent.click(retry);
    await advance(0);
    workerAnswers.mockResolvedValue(false);

    await second.fail();

    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });
});

describe("a abertura da Assinatura", () => {
  it("com o plano lido de primeira, o título não recebe o foco", async () => {
    readPlan.mockResolvedValue(PLAN);
    open();
    await advance(0);
    expect(screen.getByText("Plano Free")).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it("a falha na primeira leitura deixa o foco onde estava", async () => {
    await openWithoutPlan();
    expect(readPlan).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.body);
  });
});
