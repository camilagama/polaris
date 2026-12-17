// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
    toFake: ["Date"],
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

describe("Enter no aviso da recusa ao começar a assinatura", () => {
  it("com o foco no aviso, Enter não começa outra cobrança e o foco fica no aviso", async () => {
    const button = await openOffer();
    const call = pendingCheckout();
    await press(button);
    await call.fail(noAnswer());
    const alert = refusalAlert(CONNECTION_TEXT) as HTMLElement;
    expect(document.activeElement).toBe(alert);
    expect(startCheckout).toHaveBeenCalledTimes(1);

    const user = userEvent.setup({ delay: null });
    await user.keyboard("{Enter}");
    await advance(0);

    expect(startCheckout).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", SUBMIT).hasAttribute("disabled")).toBe(
      false
    );
    expect(document.activeElement).toBe(alert);
    expect(refusalAlert(CONNECTION_TEXT)).toBe(alert);
  });

  it("o mesmo Enter com o foco no botão de assinar começa a cobrança, para provar que a tecla chega ao formulário", async () => {
    const button = await openOffer();
    const first = pendingCheckout();
    await press(button);
    await first.fail(noAnswer());
    const second = pendingCheckout();
    act(() => {
      button.focus();
    });
    expect(document.activeElement).toBe(button);

    const user = userEvent.setup({ delay: null });
    await user.keyboard("{Enter}");
    await advance(0);

    expect(startCheckout).toHaveBeenCalledTimes(2);
    await second.fail(noAnswer());
  });
});
