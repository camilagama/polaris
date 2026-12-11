// @vitest-environment happy-dom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { SubscriptionPage } from "./subscription-page";

const readPlan = vi.fn();

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan: (input: unknown) => readPlan(input) } },
}));

const REFUSAL_KEY = "polaris.offline.plan-refused.user-a.org-a";
const LEASE_KEY = "polaris.offline.lease.user-a.org-a";

const planOf = (state: string) => ({
  accessEndsAt: state === "active" ? "2027-01-11T03:00:00.000Z" : null,
  cycleMonths: state === "active" ? 1 : null,
  kept: { historyMonths: 3, products: 0, sales: 0 },
  limits: { goals: 1, images: 50, variants: 50 },
  method: state === "active" ? "card" : null,
  nextCharge:
    state === "active"
      ? { amount: "24.90", cycleMonths: 1, on: "2027-01-10" }
      : null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [{ amount: "24.90", cycleMonths: 1 }],
  },
  proLimits: { goals: 3, images: 5000, variants: 2000 },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state,
  trialAvailable: false,
  usage: { goals: 0, images: 0, variants: 0 },
});

const flush = () =>
  act(async () => {
    for (let tick = 0; tick < 8; tick += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: each microtask turn must finish before the next
      await Promise.resolve();
    }
  });

async function openAssinatura(search: string) {
  window.history.replaceState(null, "", `/assinatura${search}`);
  render(
    <StaticOrganizationProvider
      billingSelfService
      organization={{
        id: "org-a",
        name: "Loja",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await flush();
}

beforeEach(() => {
  readPlan.mockReset();
  planRead.clear();
  window.localStorage.clear();
  window.localStorage.setItem(REFUSAL_KEY, String(Date.now()));
  window.localStorage.setItem(LEASE_KEY, "unrelated");
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("a recusa do plano lembrada no aparelho e o pagamento da assinatura", () => {
  it("o retorno concluído do checkout apaga a recusa lembrada, para a próxima partida pedir o lease", async () => {
    readPlan.mockResolvedValue(planOf("free"));
    await openAssinatura("?retorno=concluida");
    expect(window.localStorage.getItem(REFUSAL_KEY)).toBeNull();
    expect(window.localStorage.getItem(LEASE_KEY)).toBe("unrelated");
  });

  it("a assinatura que aparece como ativa também apaga, sem o parâmetro de retorno (Pix)", async () => {
    readPlan.mockResolvedValue(planOf("active"));
    await openAssinatura("");
    await waitFor(() =>
      expect(window.localStorage.getItem(REFUSAL_KEY)).toBeNull()
    );
  });

  it("quem só abre a tela da loja Grátis mantém a recusa lembrada", async () => {
    readPlan.mockResolvedValue(planOf("free"));
    await openAssinatura("");
    expect(window.localStorage.getItem(REFUSAL_KEY)).not.toBeNull();
  });

  it("o retorno cancelado não apaga a recusa", async () => {
    readPlan.mockResolvedValue(planOf("free"));
    await openAssinatura("?retorno=cancelada");
    expect(window.localStorage.getItem(REFUSAL_KEY)).not.toBeNull();
  });
});
