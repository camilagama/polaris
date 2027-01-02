// @vitest-environment happy-dom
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
import { REREAD_EVERY_MS } from "./subscription-model";
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.fn();
const startCheckout = vi.fn();

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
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
      startCheckout: (input: unknown) => startCheckout(input),
    },
  },
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const START_AGAIN = { name: "Começar de novo" };
const CHOOSE_AGAIN = { name: "Escolher outra forma de pagamento" };
const CARD = { name: /^Cartão de crédito/ };
const PIX = { name: /^Pix Automático/ };
const MONTHLY = { name: /^Mensal/ };
const SUBMIT = { name: /Começar|Assinar/ };
const WAITING_TITLE = "Falta autorizar o pagamento";
const PAYER_LABELS = ["Nome", "CPF ou CNPJ", "E-mail"];

const FREE: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 30, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [
      { amount: "24.90", cycleMonths: 1 },
      { amount: "249.00", cycleMonths: 12 },
    ],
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
};

const waitingFor = (
  method: BillingPlanView["method"],
  offered: BillingPlanView["offer"]["methods"] = FREE.offer.methods
): BillingPlanView => ({
  ...FREE,
  method,
  offer: { ...FREE.offer, methods: offered },
  state: "trial_setup",
});

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function serve(plan: BillingPlanView): void {
  // each answer is a new object, as from the server: it is what schedules the next read
  readPlan.mockImplementation(() => Promise.resolve({ ...plan }));
}

async function open(plan: BillingPlanView, search = "") {
  window.history.replaceState(null, "", `/${search}`);
  serve(plan);
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await advance(0);
}

async function press(
  role: "button" | "radio",
  options: { name: string | RegExp }
) {
  fireEvent.click(screen.getByRole(role, options));
  await advance(0);
}

function isChecked(options: { name: RegExp }): boolean {
  return (
    screen.getByRole("radio", options).getAttribute("aria-checked") === "true"
  );
}

function payerFieldsShown(): boolean {
  return PAYER_LABELS.every((label) => screen.queryByLabelText(label) !== null);
}

async function makePixCode() {
  await press("radio", PIX);
  fireEvent.change(screen.getByLabelText("Nome"), {
    target: { value: "Maria da Silva" },
  });
  fireEvent.change(screen.getByLabelText("CPF ou CNPJ"), {
    target: { value: "529.982.247-25" },
  });
  fireEvent.change(screen.getByLabelText("E-mail"), {
    target: { value: "maria@loja.test" },
  });
  startCheckout.mockResolvedValueOnce({
    handoff: { emv: "00020126pix", kind: "pix_authorization", url: null },
  });
  serve(waitingFor("pix_automatic"));
  await press("button", SUBMIT);
  // the plan read again already says Pix: only then could the method leak into the offer
  expect(screen.getByText(WAITING_TITLE)).toBeTruthy();
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-15T15:00:00.000Z"),
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  readPlan.mockReset();
  startCheckout.mockReset();
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("a forma marcada ao Começar de novo", () => {
  it("de quem escolheu Pix Automático, abre com Pix Automático e os campos do pagador", async () => {
    await open(waitingFor("pix_automatic"));

    await press("button", START_AGAIN);

    expect(isChecked(PIX)).toBe(true);
    expect(isChecked(CARD)).toBe(false);
    expect(isChecked(MONTHLY)).toBe(true);
    expect(payerFieldsShown()).toBe(true);
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it("de quem escolheu Cartão, abre com Cartão", async () => {
    await open(waitingFor("card"));

    await press("button", START_AGAIN);

    expect(isChecked(CARD)).toBe(true);
    expect(payerFieldsShown()).toBe(false);
  });

  it("com Pix Automático fora das formas oferecidas, abre com a primeira oferecida", async () => {
    await open(waitingFor("pix_automatic", ["card"]));

    await press("button", START_AGAIN);

    expect(isChecked(CARD)).toBe(true);
    expect(screen.queryByRole("radio", PIX)).toBeNull();
    expect(payerFieldsShown()).toBe(false);
  });

  it("Pix Automático que volta a ser oferecido numa releitura não toma a marca", async () => {
    await open(waitingFor("pix_automatic", ["card"]));
    await press("button", START_AGAIN);
    serve(waitingFor("pix_automatic"));

    await advance(REREAD_EVERY_MS);

    expect(isChecked(PIX)).toBe(false);
    expect(isChecked(CARD)).toBe(true);
  });

  it("a pessoa troca para Cartão, o plano é relido e Cartão continua marcado", async () => {
    await open(waitingFor("pix_automatic"));
    await press("button", START_AGAIN);
    expect(isChecked(PIX)).toBe(true);
    await press("radio", CARD);
    const reads = readPlan.mock.calls.length;

    await advance(REREAD_EVERY_MS);

    expect(readPlan.mock.calls.length).toBeGreaterThan(reads);
    expect(isChecked(CARD)).toBe(true);
    expect(isChecked(PIX)).toBe(false);
  });
});

describe("a oferta aberta por outro caminho", () => {
  it("na loja Free, abre com Cartão marcado", async () => {
    await open(FREE);

    expect(isChecked(CARD)).toBe(true);
    expect(isChecked(MONTHLY)).toBe(true);
    expect(payerFieldsShown()).toBe(false);
  });

  it("na volta cancelada da página do cartão, abre com Cartão mesmo para quem escolheu Pix", async () => {
    await open(waitingFor("pix_automatic"), "?retorno=cancelada");

    expect(isChecked(CARD)).toBe(true);
  });

  it("em Escolher outra forma de pagamento com o código na tela, abre com Cartão", async () => {
    await open(FREE);
    await makePixCode();

    await press("button", CHOOSE_AGAIN);

    expect(isChecked(CARD)).toBe(true);
    expect(payerFieldsShown()).toBe(false);
  });

  it("o código gerado depois de Começar de novo não deixa Pix marcado para Escolher outra forma", async () => {
    await open(waitingFor("pix_automatic"));
    await press("button", START_AGAIN);
    await makePixCode();

    await press("button", CHOOSE_AGAIN);

    expect(isChecked(CARD)).toBe(true);
  });
});
