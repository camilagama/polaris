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
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.fn();
const startCheckout = vi.fn();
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

const PLAN = {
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

const CONNECTION_TEXT =
  "A conexão falhou antes da resposta. Nada foi cobrado. Confira a conexão e tente novamente.";
const SUBMIT = { name: /Começar|Assinar|Abrindo|Gerando/ };

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

interface Pending {
  fail: (error: unknown) => Promise<void>;
  succeed: (handoff: unknown) => Promise<void>;
}

function pendingCheckout(): Pending {
  let settle:
    | { fail: (error: unknown) => void; succeed: (value: unknown) => void }
    | undefined;
  startCheckout.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        settle = { fail: reject, succeed: resolve };
      })
  );
  return {
    fail: async (error) => {
      settle?.fail(error);
      await advance(0);
    },
    succeed: async (handoff) => {
      settle?.succeed({ handoff });
      await advance(0);
    },
  };
}

const noAnswer = () => new TypeError("Failed to fetch");

async function openOffer() {
  readPlan.mockResolvedValue(PLAN);
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await advance(0);
  return screen.getByRole("button", SUBMIT);
}

/**
 * The browser drops the focus of a control that turns `disabled` while the call runs. happy-dom keeps it and ignores
 * `blur()` on a disabled control, so the test lets go of the button on the form's submit, before React disables it.
 */
async function press(button: HTMLElement) {
  button.focus();
  const form = button.closest("form");
  form?.addEventListener("submit", () => button.blur(), { once: true });
  fireEvent.click(button);
  await advance(0);
  expect(button.hasAttribute("disabled")).toBe(true);
  expect(document.activeElement).toBe(document.body);
}

const refusalAlert = (text: string) =>
  screen.getByText(text).closest('[role="alert"]');

const START = new Date("2026-12-15T15:00:00.000Z").getTime();
let started = 0;
let assign: ReturnType<typeof vi.fn>;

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
  startCheckout.mockReset();
  workerAnswers.mockReset();
  workerAnswers.mockResolvedValue(true);
  planRead.clear();
  assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({
    ...window.location,
    assign,
  } as unknown as Location);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("o foco depois da recusa ao começar a assinatura", () => {
  it("vai ao aviso quando o servidor recusa, com os controles já religados", async () => {
    const button = await openOffer();
    const call = pendingCheckout();
    await press(button);

    await call.fail(noAnswer());

    const alert = refusalAlert(CONNECTION_TEXT);
    expect(alert).not.toBeNull();
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(alert);
    expect(document.activeElement).not.toBe(button);
  });

  it("vai ao aviso quando o endereço do provedor é inválido", async () => {
    const button = await openOffer();
    const call = pendingCheckout();
    await press(button);

    await call.succeed({ kind: "redirect", url: "https://exemplo.test/pagar" });

    expect(assign).not.toHaveBeenCalled();
    const alert = screen.getByRole("alert");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(alert);
  });

  it("repete o foco em uma segunda recusa com o mesmo texto", async () => {
    const button = await openOffer();
    const first = pendingCheckout();
    await press(button);
    await first.fail(noAnswer());
    const firstAlert = refusalAlert(CONNECTION_TEXT);
    expect(document.activeElement).toBe(firstAlert);

    const second = pendingCheckout();
    await press(screen.getByRole("button", SUBMIT));
    expect(document.activeElement).toBe(document.body);
    await second.fail(noAnswer());

    const secondAlert = refusalAlert(CONNECTION_TEXT);
    expect(secondAlert).not.toBeNull();
    expect(document.activeElement).toBe(secondAlert);
    expect(startCheckout).toHaveBeenCalledTimes(2);
  });

  it("o foco não fica no botão de assinar, e trocar a escolha tira o aviso sem levar o foco a outro controle", async () => {
    const button = await openOffer();
    const call = pendingCheckout();
    await press(button);
    await call.fail(noAnswer());
    const alert = refusalAlert(CONNECTION_TEXT) as HTMLElement;
    expect(document.activeElement).toBe(alert);

    expect(alert.closest("form")?.contains(button)).toBe(true);
    expect(document.activeElement).not.toBe(button);
    expect(document.activeElement?.tagName).toBe("DIV");
    expect(startCheckout).toHaveBeenCalledTimes(1);

    const choice = screen.getAllByRole("radio")[1] as HTMLElement;
    fireEvent.click(choice);
    await advance(0);
    expect(screen.queryByText(CONNECTION_TEXT)).toBeNull();
    expect(document.activeElement).toBe(document.body);
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });

  it("não move o foco na ida à página do provedor, com uma só chamada", async () => {
    const button = await openOffer();
    const call = pendingCheckout();
    await press(button);

    await call.succeed({
      kind: "redirect",
      url: "https://pagar.asaas.com/c/abc",
    });

    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith("https://pagar.asaas.com/c/abc");
    expect(startCheckout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("não move o foco para um aviso ao receber o código Pix, com uma só chamada", async () => {
    const button = await openOffer();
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
    const call = pendingCheckout();
    await press(button);

    await call.succeed({
      emv: "00020126580014br.gov.bcb.pix",
      kind: "pix",
      url: null,
    });

    expect(startCheckout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByDisplayValue("00020126580014br.gov.bcb.pix")
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Pix Automático" })
    );
  });
});
