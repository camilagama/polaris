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
import {
  REREAD_EVERY_MS,
  REREAD_FOR_MS,
  UNCONFIRMED_RETURN_TEXT,
} from "./subscription-model";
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
const CONFIRMING = "Confirmando o pagamento…";
const OFFER_TITLE = { name: "Plano Pro" };
const PIX_TITLE = { name: "Pix Automático" };
const SUBMIT = { name: /Começar|Assinar/ };

const FREE = {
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
} as BillingPlanView;

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function openBack(retorno: string, plan: BillingPlanView) {
  window.history.replaceState(null, "", `/?retorno=${retorno}`);
  // each answer is a new object, as from the server: it is what schedules the next read
  readPlan.mockImplementation(() => Promise.resolve({ ...plan }));
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await advance(0);
}

/** One `act` per read: React schedules the next one only when the `act` of the answer ends. */
async function waitItOut(leftMs = REREAD_FOR_MS): Promise<void> {
  if (leftMs <= 0) {
    return;
  }
  await advance(REREAD_EVERY_MS);
  await waitItOut(leftMs - REREAD_EVERY_MS);
}

async function makePixCode() {
  fireEvent.click(screen.getAllByRole("radio")[3] as HTMLElement);
  await advance(0);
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
    handoff: { emv: "00020126pix", kind: "pix", url: null },
  });
  fireEvent.click(screen.getByRole("button", SUBMIT));
  await advance(0);
  expect(screen.getByRole("heading", PIX_TITLE)).toBeTruthy();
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

describe("a oferta depois da volta da página do cartão", () => {
  it("com o checkout expirado, a loja que ainda espera o método recebe a oferta de volta", async () => {
    await openBack("expirada", { ...FREE, state: "trial_setup" });

    expect(screen.getByRole("heading", OFFER_TITLE)).toBeTruthy();
  });

  it("a loja Free acima do limite recebe a oferta de volta quando a confirmação não chega em 2 minutos", async () => {
    await openBack("concluida", {
      ...FREE,
      state: "free_over_limit",
      usage: { ...FREE.usage, variants: 60 },
    });
    expect(screen.queryByRole("heading", OFFER_TITLE)).toBeNull();

    await waitItOut();

    expect(screen.getByRole("heading", OFFER_TITLE)).toBeTruthy();
    expect(screen.getByText(UNCONFIRMED_RETURN_TEXT)).toBeTruthy();
    expect(screen.queryByText(CONFIRMING)).toBeNull();
  });

  it("quem gera o Pix e escolhe outra forma vê a oferta, e não a confirmação do cartão", async () => {
    await openBack("concluida", FREE);
    await waitItOut();
    await makePixCode();

    fireEvent.click(
      screen.getByRole("button", { name: "Escolher outra forma de pagamento" })
    );
    await advance(0);

    expect(screen.getByRole("heading", OFFER_TITLE)).toBeTruthy();
    expect(screen.queryByText(CONFIRMING)).toBeNull();
  });

  it("com o código Pix na tela, não aparece o aviso de retorno do cartão não confirmado", async () => {
    await openBack("concluida", FREE);
    await waitItOut();
    expect(screen.getByText(UNCONFIRMED_RETURN_TEXT)).toBeTruthy();
    await makePixCode();

    await waitItOut();

    expect(screen.getByRole("heading", PIX_TITLE)).toBeTruthy();
    // the Pix wait ran out too: only then could the notice of the card come back
    expect(screen.getByRole("button", { name: "Atualizar" })).toBeTruthy();
    expect(screen.queryByText(UNCONFIRMED_RETURN_TEXT)).toBeNull();
  });
});
