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
const connection = vi.hoisted((): { onReturn: () => void } => ({
  onReturn: () => undefined,
}));

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    connection.onReturn = onReturn;
    return true;
  },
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
const PAGE_TITLE = { level: 1, name: "Assinatura" };
const CHOOSE_AGAIN = { name: "Escolher outra forma de pagamento" };
const SALE_LINE = /No plano mensal, o Pro custa/;
// the offline runtime keeps a plan refusal of the store under this prefix
const REFUSAL_KEY = "polaris.offline.plan-refused.usuario.loja";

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
const WAITING = { ...FREE, state: "trial_setup" } as BillingPlanView;
const TRIALING = {
  ...FREE,
  cycleMonths: 1,
  method: "card",
  state: "trialing",
  trialAvailable: false,
} as BillingPlanView;
const GRACE = {
  ...TRIALING,
  accessEndsAt: "2026-12-20T02:59:59.999Z",
  state: "grace",
} as BillingPlanView;

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

// each answer is a new object, as from the server: it is what schedules the next read
const answers = (plan: BillingPlanView) =>
  readPlan.mockImplementation(() => Promise.resolve({ ...plan }));

async function open(plan: BillingPlanView) {
  answers(plan);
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

async function readsAgain(plan: BillingPlanView) {
  answers(plan);
  act(() => connection.onReturn());
  await advance(0);
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-15T15:00:00.000Z"),
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  readPlan.mockReset();
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("o que a Assinatura faz quando o plano passa a ser Pro", () => {
  it("na carência, o aparelho esquece a recusa por limite que tinha guardado", async () => {
    localStorage.setItem(REFUSAL_KEY, "1");

    await open(GRACE);

    expect(localStorage.getItem(REFUSAL_KEY)).toBeNull();
  });

  it("a escolha de outra forma não sobra para quando a loja volta ao Free", async () => {
    await open(WAITING);
    fireEvent.click(screen.getByRole("button", CHOOSE_AGAIN));
    await advance(0);

    await readsAgain(TRIALING);
    expect(screen.getByText("Pro, em teste")).toBeTruthy();
    await readsAgain({ ...FREE, trialAvailable: false });

    expect(screen.getByText(SALE_LINE)).toBeTruthy();
  });

  it("não puxa o foco de quem estava na oferta, fora da espera", async () => {
    await open(FREE);
    const option = screen.getAllByRole("radio")[0] as HTMLElement;
    act(() => option.focus());
    expect(document.activeElement).toBe(option);

    await readsAgain(TRIALING);

    expect(option.isConnected).toBe(false);
    expect(document.activeElement).not.toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("leva o foco a Assinatura mesmo depois de a janela perder o foco durante a espera", async () => {
    await open(WAITING);
    const button = screen.getByRole("button", CHOOSE_AGAIN);
    act(() => button.focus());
    // another tab or app: the browser blurs the control, which stays the active element
    fireEvent.focusOut(button);
    expect(document.activeElement).toBe(button);

    await readsAgain(TRIALING);

    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });

  it("leva o foco a Assinatura quando a confirmação do cartão sai com o foco nela", async () => {
    window.history.replaceState(null, "", "/?retorno=concluida");
    // a Free store would get the offer back after 2 min; the one waiting for the method keeps the confirmation
    await open(WAITING);
    await waitItOut();
    const reread = screen.getByRole("button", { name: "Atualizar" });
    act(() => reread.focus());
    fireEvent.click(reread);
    await advance(0);
    expect(document.activeElement).toBe(
      screen.getByText("Confirmando o pagamento…")
    );

    await readsAgain(TRIALING);

    expect(screen.queryByText("Confirmando o pagamento…")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", PAGE_TITLE)
    );
  });
});
