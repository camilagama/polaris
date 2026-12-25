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

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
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

const SUBMIT = { name: /Começar|Assinar/ };

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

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
});

describe("voltar a ver a aba enquanto o checkout ainda não respondeu", () => {
  it("o botão continua travado e um segundo toque não abre outro checkout", async () => {
    readPlan.mockResolvedValue(FREE);
    startCheckout.mockReturnValue(new Promise(() => undefined));
    render(
      <StaticOrganizationProvider
        billingSelfService
        organization={ORGANIZATION}
      >
        <SubscriptionPage />
      </StaticOrganizationProvider>
    );
    await flush();
    const submit = screen.getByRole("button", SUBMIT);
    fireEvent.click(submit);
    await flush();
    expect(submit.hasAttribute("disabled")).toBe(true);

    fireEvent(document, new Event("visibilitychange"));
    await flush();
    fireEvent.click(submit);
    await flush();

    expect(document.visibilityState).toBe("visible");
    expect(submit.hasAttribute("disabled")).toBe(true);
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });
});
