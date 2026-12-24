// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";

const readPlan = vi.fn();
const requestRefund = vi.fn();

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: {
      readPlan: (input: unknown) => readPlan(input),
      requestRefund: (input: unknown) => requestRefund(input),
    },
  },
}));

const { PlanActions } = await import("./subscription-commands");
const { SubscriptionPage } = await import("./subscription-page");

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const NOW = "2026-12-15T15:00:00.000Z";

const PLAN = {
  accessEndsAt: null,
  cycleMonths: 1,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
  method: "card",
  nextCharge: { amount: "24.90", cycleMonths: 1, on: "2027-01-14" },
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [{ amount: "24.90", cycleMonths: 1 }],
  },
  recovery: null,
  refund: { amount: "24.90", until: "2026-12-20T15:00:00.000Z", via: "app" },
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "active",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 10 },
} as BillingPlanView;

const REFUND_BUTTON = { name: "Desistir e receber o reembolso" };
const KEEP_PRO = { name: "Continuar no Pro" };
const NOT_DONE = "Reembolso não concluído.";
const REQUESTED = /Pedimos o reembolso de/;

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(NOW),
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  readPlan.mockReset();
  requestRefund.mockReset();
  planRead.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("o reembolso pedido à espera da confirmação", () => {
  it("a tela diz que foi pedido e não que não foi concluído, enquanto o plano relido ainda o mostra pendente", async () => {
    readPlan.mockResolvedValueOnce(PLAN);
    readPlan.mockResolvedValue({
      ...PLAN,
      refundPending: true,
      renewalCancelled: true,
    });
    requestRefund.mockResolvedValue({
      amount: "24.90",
      result: "refund_requested",
      until: "2026-12-20T15:00:00.000Z",
    });
    render(
      <StaticOrganizationProvider
        billingSelfService
        organization={ORGANIZATION}
      >
        <SubscriptionPage />
      </StaticOrganizationProvider>
    );
    await advance(0);
    fireEvent.click(screen.getByRole("button", REFUND_BUTTON));
    await advance(0);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", REFUND_BUTTON)
    );
    await advance(500);
    expect(readPlan.mock.calls.length).toBeGreaterThan(1);
    expect(screen.getByText(REQUESTED)).toBeTruthy();
    expect(screen.queryByText(NOT_DONE)).toBeNull();
  });
});

const noop = () => undefined;
const titleRef: { current: HTMLHeadingElement | null } = { current: null };

/** The refund's block with the screen's title above it, as the page draws them. */
function Block({ plan }: { plan: BillingPlanView }) {
  const [dialog, setDialog] = useState<"cancel" | "refund" | null>(null);
  return (
    <>
      <h1 ref={titleRef} tabIndex={-1}>
        Assinatura
      </h1>
      <PlanActions
        dialog={dialog}
        onDialog={setDialog}
        onOutcome={noop}
        onReread={noop}
        organizationId="org_1"
        outcome={null}
        plan={plan}
        title={titleRef}
      />
    </>
  );
}

describe("a confirmação do reembolso que fecha com animação", () => {
  it("com o prazo acabado enquanto ela estava aberta, o foco vai ao título quando ela termina de sair", async () => {
    let finish: () => void = noop;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const view = render(<Block plan={PLAN} />);
    const button = screen.getByRole("button", REFUND_BUTTON);
    act(() => button.focus());
    fireEvent.click(button);
    await advance(0);
    view.rerender(<Block plan={{ ...PLAN, refund: null }} />);
    // a browser keeps the dialog, and the focus in it, until its exit transition ends
    Object.defineProperty(screen.getByRole("dialog"), "getAnimations", {
      configurable: true,
      value: () => [{ finished, pending: false, playState: "running" }],
    });
    fireEvent.click(screen.getByRole("button", KEEP_PRO));
    await advance(100);
    expect(screen.queryByRole("dialog")).not.toBeNull();
    await act(async () => {
      finish();
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Assinatura");
  });
});
