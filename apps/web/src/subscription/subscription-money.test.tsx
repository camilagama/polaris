// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

const { OfferCard } = await import("./subscription-offer");
const { paymentLines, planHeadline } = await import("./subscription-model");
const { PlanCard } = await import("./subscription-parts");

const PLAN: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: 1,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
  method: "card",
  nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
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
  state: "active",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 26 },
};

const NOW = new Date("2026-11-20T15:00:00.000Z");

beforeEach(() => {
  state.hidden = false;
});
afterEach(cleanup);

const noop = () => undefined;
const CENTS = /\d+,\d{2}/;

function renderOffer() {
  return render(
    <OfferCard
      now={NOW}
      onEdit={noop}
      onReread={noop}
      onStart={noop}
      online
      organizationId="org_1"
      payerDefaults={{ email: "dono@loja.test", name: "Dono" }}
      pending={false}
      plan={{ ...PLAN, cycleMonths: null, nextCharge: null, state: "free" }}
      refusal={null}
    />
  );
}

describe("os valores em reais do Pro ativo", () => {
  it("a próxima cobrança escreve o valor pelo componente de dinheiro, em mono, e as palavras ficam fora dele", () => {
    expect(paymentLines(PLAN)).not.toBeNull();
    render(<PlanCard headline={planHeadline(PLAN, NOW)} plan={PLAN} />);
    const label = screen.getByText("Próxima cobrança");
    const value = label.parentElement?.querySelector("dd") as HTMLElement;
    const amount = within(value).getByText("R$ 24,90");
    expect(amount.className).toContain("font-mono");
    expect(value.textContent).toContain("23/11/2026");
    expect(amount.parentElement).toBe(value);
    expect(value.className).not.toContain("font-mono");
  });

  it("com os valores escondidos, nenhum valor da oferta nem da próxima cobrança aparece e as palavras ficam", () => {
    state.hidden = true;
    renderOffer();
    const offer = screen.getByRole("radiogroup", { name: "Cobrança" });
    expect(offer.textContent).not.toContain("24,90");
    expect(offer.textContent).not.toContain("249,00");
    expect(offer.textContent).toContain("por mês");
    expect(screen.getByTestId("subscription-terms").textContent).not.toMatch(
      CENTS
    );
    expect(screen.getByTestId("subscription-terms").textContent).toContain(
      "A primeira cobrança, de"
    );
    cleanup();
    render(<PlanCard headline={planHeadline(PLAN, NOW)} plan={PLAN} />);
    const value = screen
      .getByText("Próxima cobrança", { exact: true })
      .parentElement?.querySelector("dd");
    expect(value?.textContent).not.toContain("24,90");
    expect(value?.textContent).toContain("23/11/2026");
  });
});
