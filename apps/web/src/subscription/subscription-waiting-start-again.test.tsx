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
import { REREAD_EVERY_MS, REREAD_FOR_MS } from "./subscription-model";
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

const WAIT_TEXT = "Esta tela atualiza sozinha quando o banco aprovar.";
const UNCONFIRMED_LINE =
  "Ainda não recebemos a confirmação. Ela pode demorar alguns minutos.";
const CARD_TEXT =
  "Se você concluiu na página do Asaas, não assine de novo. Se não concluiu, comece de novo.";
const PIX_TEXT =
  "Se você já autorizou no app do banco, não gere outro. Se não autorizou, comece de novo para gerar um código.";
const START_AGAIN = { name: "Começar de novo" };
const CHOOSE_AGAIN = { name: "Escolher outra forma de pagamento" };
const OFFER_TITLE = { name: "Plano Pro" };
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

const waitingFor = (method: BillingPlanView["method"]): BillingPlanView => ({
  ...FREE,
  method,
  state: "trial_setup",
});

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function open(plan: BillingPlanView, search = "") {
  window.history.replaceState(null, "", `/${search}`);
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

/** The text of each paragraph of what waits for the provider, in the order of the page. */
function waitingParagraphs(): (string | null)[] {
  const waiting = document.querySelector("[data-provider-waiting]");
  return [...(waiting?.querySelectorAll("p") ?? [])].map(
    (paragraph) => paragraph.textContent
  );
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

describe.each([
  ["card", CARD_TEXT],
  ["pix_automatic", PIX_TEXT],
] as const)("a espera sem código de quem escolheu %s", (method, text) => {
  it("diz os dois caminhos num parágrafo próprio, abaixo da frase de espera, e o botão é Começar de novo", async () => {
    await open(waitingFor(method));

    expect(waitingParagraphs()).toEqual([WAIT_TEXT, text]);
    expect(screen.getByRole("button", START_AGAIN)).toBeTruthy();
    expect(screen.queryByRole("button", CHOOSE_AGAIN)).toBeNull();
  });

  it("depois dos 2 minutos a frase nova e o botão seguem na tela", async () => {
    await open(waitingFor(method));

    await waitItOut();

    expect(waitingParagraphs()).toEqual([UNCONFIRMED_LINE, text]);
    expect(screen.getByRole("button", START_AGAIN)).toBeTruthy();
  });

  it("Começar de novo reabre a oferta, com o foco no título dela", async () => {
    await open(waitingFor(method));
    const button = screen.getByRole("button", START_AGAIN);
    button.focus();

    fireEvent.click(button);
    await advance(0);

    expect(document.activeElement).toBe(
      screen.getByRole("heading", OFFER_TITLE)
    );
    expect(screen.queryByText(text)).toBeNull();
    expect(screen.queryByRole("button", START_AGAIN)).toBeNull();
    expect(startCheckout).not.toHaveBeenCalled();
  });
});

describe("a espera que não muda", () => {
  it("sem método, fica só a frase de espera e Escolher outra forma de pagamento", async () => {
    await open(waitingFor(null));

    expect(waitingParagraphs()).toEqual([WAIT_TEXT]);
    expect(screen.getByRole("button", CHOOSE_AGAIN)).toBeTruthy();
    expect(screen.queryByRole("button", START_AGAIN)).toBeNull();
  });

  it("com o código Pix na tela, não aparecem a frase nova nem Começar de novo", async () => {
    await open(FREE);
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
      handoff: { emv: "00020126pix", kind: "pix_authorization", url: null },
    });
    readPlan.mockImplementation(() =>
      Promise.resolve(waitingFor("pix_automatic"))
    );

    fireEvent.click(screen.getByRole("button", SUBMIT));
    await advance(0);

    expect(screen.getByLabelText("Código Pix (copia e cola)")).toBeTruthy();
    expect(screen.queryByText(PIX_TEXT)).toBeNull();
    expect(screen.queryByRole("button", START_AGAIN)).toBeNull();
    expect(screen.getByRole("button", CHOOSE_AGAIN)).toBeTruthy();
  });

  it("na confirmação da volta do cartão, não aparecem a frase nova nem o botão", async () => {
    await open(waitingFor("card"), "?retorno=concluida");

    expect(screen.getByText("Confirmando o pagamento…")).toBeTruthy();
    expect(screen.queryByText(CARD_TEXT)).toBeNull();
    expect(screen.queryByRole("button", START_AGAIN)).toBeNull();
    expect(screen.queryByRole("button", CHOOSE_AGAIN)).toBeNull();
  });
});
