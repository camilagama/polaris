// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));
vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { PlanActions } = await import("./subscription-commands");

const UNTIL = "2026-11-25T02:59:59.000Z";

const REFUND = { amount: "24.90", until: UNTIL, via: "app" } as const;

const PLAN: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: 1,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
  method: "card",
  nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-12-23" },
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [
      { amount: "24.90", cycleMonths: 1 },
      { amount: "249.00", cycleMonths: 12 },
    ],
  },
  recovery: null,
  refund: REFUND,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: true,
  resubscribeFrom: null,
  state: "active",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 26 },
};

const HINT = /Vale até/;
const RECEIVE = /Você recebe/;
const SUPPORT = /Para desistir e receber o reembolso/;

const noop = () => undefined;

function renderActions(props: Partial<Parameters<typeof PlanActions>[0]> = {}) {
  return render(
    <PlanActions
      dialog={null}
      onDialog={noop}
      onOutcome={noop}
      onReread={noop}
      organizationId="org_1"
      outcome={null}
      plan={PLAN}
      {...props}
    />
  );
}

function expectInlineAmount(element: HTMLElement) {
  expect(element.className).toContain("tabular-nums");
  expect(element.className).not.toContain("font-mono");
}

function amountIn(container: HTMLElement, text: string) {
  return within(container).getByText(text);
}

beforeEach(() => {
  state.hidden = false;
});
afterEach(cleanup);

describe("os valores em reais dos comandos da Assinatura saem na face das palavras", () => {
  it("a dica de desistir e receber o reembolso escreve o valor em Geist, e as palavras ficam fora dele", () => {
    renderActions();
    const hint = screen.getByText(HINT, { selector: "p" });
    const amount = amountIn(hint, "R$ 24,90");
    expectInlineAmount(amount);
    expect(hint.textContent).toContain("Devolvemos R$ 24,90 e o Pro termina");
  });

  it("a descrição do diálogo de reembolso escreve o valor em Geist", () => {
    renderActions({ dialog: "refund" });
    const dialog = screen.getByRole("dialog");
    const description = within(dialog).getByText(RECEIVE);
    const amount = amountIn(description, "R$ 24,90");
    expectInlineAmount(amount);
    expect(description.textContent).toContain("Você recebe R$ 24,90 de volta");
  });

  it("o resultado do reembolso pedido escreve o valor em Geist", () => {
    renderActions({
      outcome: { amount: "24.90", kind: "refund_requested" },
    });
    const alert = screen.getByRole("status");
    const amount = amountIn(alert, "R$ 24,90");
    expectInlineAmount(amount);
    expect(alert.textContent).toContain("Pedimos o reembolso de R$ 24,90.");
  });

  it("a linha do reembolso por suporte escreve o valor em Geist", () => {
    renderActions({
      plan: { ...PLAN, refund: { ...REFUND, via: "suporte" } },
    });
    const line = screen.getByText(SUPPORT);
    const amount = amountIn(line, "R$ 24,90");
    expectInlineAmount(amount);
    expect(line.textContent).toContain("reembolso de R$ 24,90, escreva");
  });

  it("com Esconder valores ligado, o valor da dica sai mascarado e as palavras ficam", () => {
    state.hidden = true;
    renderActions();
    const hint = screen.getByText(HINT, { selector: "p" });
    expect(hint.textContent).not.toContain("24,90");
    expect(hint.textContent).toContain("Devolvemos R$ ••••");
  });
});
