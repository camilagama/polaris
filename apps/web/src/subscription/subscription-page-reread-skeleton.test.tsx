// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.hoisted(() => vi.fn());

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan } },
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const LOADING = "Carregando a assinatura…";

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

/** The connection of the tab: the screen's own hook sees it drop and come back. */
let up = true;
const listeners = new Set<() => void>();

function connection(online: boolean) {
  return act(async () => {
    up = online;
    for (const listener of listeners) {
      listener();
    }
    await Promise.resolve();
  });
}

describe("Assinatura, a releitura depois de uma queda sem nada lido", () => {
  beforeEach(() => {
    readPlan.mockReset();
    planRead.clear();
    up = true;
    listeners.clear();
    vi.spyOn(browserConnection, "isOnline").mockImplementation(() => up);
    vi.spyOn(browserConnection, "subscribe").mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
    // no answer of the probe: a read with no answer counts as offline
    vi.spyOn(browserConnection, "probeNow").mockResolvedValue("offline");
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("mostra o esqueleto enquanto lê, e depois o plano", async () => {
    up = false;
    readPlan.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      await Promise.resolve(
        render(
          <StaticOrganizationProvider
            billingSelfService
            organization={ORGANIZATION}
          >
            <SubscriptionPage />
          </StaticOrganizationProvider>
        )
      );
    });
    let answer: (plan: BillingPlanView) => void = () => undefined;
    readPlan.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );

    await connection(true);

    expect(readPlan).toHaveBeenCalledTimes(2);
    expect(screen.getByText(LOADING)).toBeTruthy();
    await act(async () => {
      await Promise.resolve(answer(PLAN));
    });
    expect(screen.queryByText(LOADING)).toBeNull();
    expect(screen.getByText("Plano Free")).toBeTruthy();
  });
});
