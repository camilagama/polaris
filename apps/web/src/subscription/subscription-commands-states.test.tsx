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

const openOverduePayment = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: {
      openOverduePayment: (input: unknown) => openOverduePayment(input),
    },
  },
}));

const { PlanActions, RefundRetry } = await import("./subscription-commands");

const ACTIVE: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: 1,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
  method: "card",
  nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-12-23" },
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
  state: "active",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 26 },
};
const GRACE: BillingPlanView = {
  ...ACTIVE,
  recovery: "provider_page",
  state: "grace",
};
const UNTIL = "2026-12-30T15:00:00.000Z";

const PAGE = "https://sandbox.asaas.com/i/abc123";
const PAY = { name: "Pagar a cobrança pendente" };
const NOT_PAID = "Renovação cancelada. A cobrança pendente não será paga.";
const UNSAFE_PAGE = /Não conseguimos abrir a página de pagamento agora/;

const noop = () => undefined;
const onReread = vi.fn();
const open = vi.fn();
let visibility: DocumentVisibilityState = "visible";

function actions(plan: BillingPlanView) {
  return (
    <PlanActions
      dialog={null}
      onDialog={noop}
      onOutcome={noop}
      onReread={onReread}
      organizationId="org_1"
      outcome={null}
      plan={plan}
    />
  );
}

async function pay() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", PAY));
    await Promise.resolve();
  });
}

function turn(state: DocumentVisibilityState) {
  visibility = state;
  fireEvent(document, new Event("visibilitychange"));
}

const answerWith = (url: string) =>
  openOverduePayment.mockResolvedValue({
    handoff: { kind: "redirect", url },
  });

beforeEach(() => {
  openOverduePayment.mockReset();
  onReread.mockReset();
  open.mockReset();
  visibility = "visible";
  vi.spyOn(window, "open").mockImplementation(open);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a página da cobrança pendente", () => {
  it("um endereço fora do Asaas não é aberto nem vira link, e a tela diz que não abriu", async () => {
    answerWith("https://asaas.com.exemplo.test/i/abc123");
    render(actions(GRACE));
    await pay();
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText(UNSAFE_PAGE)).toBeTruthy();
  });

  it("o plano é relido quando a pessoa volta para a aba, não quando sai dela", async () => {
    answerWith(PAGE);
    render(actions(GRACE));
    await pay();
    turn("hidden");
    expect(onReread).not.toHaveBeenCalled();
    turn("visible");
    expect(onReread).toHaveBeenCalledTimes(1);
  });

  it("depois que o bloco sai da tela, voltar à aba não relê o plano", async () => {
    answerWith(PAGE);
    const view = render(actions(GRACE));
    await pay();
    expect(open).toHaveBeenCalledTimes(1);
    view.rerender(actions(ACTIVE));
    turn("visible");
    expect(onReread).not.toHaveBeenCalled();
  });
});

describe("o que cada estado da assinatura oferece", () => {
  it("na carência com a renovação cancelada não há botão de pagar, só o aviso de que a cobrança não será paga", () => {
    render(actions({ ...GRACE, renewalCancelled: true }));
    expect(screen.queryByRole("button", PAY)).toBeNull();
    expect(screen.getByText(NOT_PAID)).toBeTruthy();
  });

  it("na carência sem página de cobrança e com a renovação cancelada, o bloco não diz nada", () => {
    const view = render(
      actions({
        ...GRACE,
        method: "pix_automatic",
        recovery: null,
        renewalCancelled: true,
      })
    );
    expect(view.container.textContent).toBe("");
  });

  it("com o reembolso ainda não concluído há só o botão de tentar de novo, sem o de desistir", () => {
    const plan: BillingPlanView = {
      ...ACTIVE,
      refund: { amount: "24.90", until: UNTIL, via: "app" },
      refundPending: true,
      renewalCancelled: true,
    };
    render(
      <>
        <RefundRetry onDialog={noop} plan={plan} />
        {actions(plan)}
      </>
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Tentar o reembolso de novo",
    ]);
  });

  it("o reembolso pendente que é do suporte não oferece tentar de novo pelo app", () => {
    const view = render(
      <RefundRetry
        onDialog={noop}
        plan={{
          ...ACTIVE,
          refund: { amount: "24.90", until: UNTIL, via: "suporte" },
          refundPending: true,
        }}
      />
    );
    expect(view.container.textContent).toBe("");
  });
});
