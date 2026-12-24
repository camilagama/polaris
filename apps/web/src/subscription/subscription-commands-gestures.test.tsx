// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cancelRenewal = vi.fn();
const openOverduePayment = vi.fn();
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: {
      cancelRenewal: (input: unknown) => cancelRenewal(input),
      openOverduePayment: (input: unknown) => openOverduePayment(input),
    },
  },
}));

const { PlanActions } = await import("./subscription-commands");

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

const PAGE = "https://sandbox.asaas.com/i/abc123";
const PAY = { name: "Pagar a cobrança pendente" };
const CANCEL = { name: "Cancelar a renovação" };
const CONFIRM = { name: "Confirmar o cancelamento" };
const KEEP_PRO = { name: "Continuar no Pro" };
const RATE_LIMITED = { data: { reason: "billing_command_rate_limited" } };
const NOTHING_OVERDUE = { data: { reason: "no_overdue_payment" } };

const noop = () => undefined;

function Harness({ plan }: { plan: BillingPlanView }) {
  const [dialog, setDialog] = useState<"cancel" | "refund" | null>(null);
  return (
    <PlanActions
      dialog={dialog}
      onDialog={setDialog}
      onOutcome={noop}
      onReread={noop}
      organizationId="org_1"
      outcome={null}
      plan={plan}
    />
  );
}

const press = async (name: { name: string }) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", name));
    await Promise.resolve();
  });
};

const requestIds = (command: typeof cancelRenewal) =>
  command.mock.calls.map(
    ([input]) => (input as { requestId: string }).requestId
  );

async function openCancel() {
  render(<Harness plan={ACTIVE} />);
  await press(CANCEL);
}

beforeEach(() => {
  cancelRenewal.mockReset();
  openOverduePayment.mockReset();
  openOverduePayment.mockResolvedValue({
    handoff: { kind: "redirect", url: PAGE },
  });
  vi.spyOn(window, "open").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("o identificador do pedido é o do gesto", () => {
  it("tentar de novo depois de uma falha que pede repetir manda o mesmo identificador", async () => {
    openOverduePayment.mockRejectedValueOnce(RATE_LIMITED);
    render(<Harness plan={GRACE} />);
    await press(PAY);
    await press(PAY);
    const [first, second] = requestIds(openOverduePayment);
    expect(openOverduePayment).toHaveBeenCalledTimes(2);
    expect(second).toBe(first);
  });

  it("pagar de novo depois de a página abrir é outro gesto, com identificador novo", async () => {
    render(<Harness plan={GRACE} />);
    await press(PAY);
    await press(PAY);
    const [first, second] = requestIds(openOverduePayment);
    expect(openOverduePayment).toHaveBeenCalledTimes(2);
    expect(second).not.toBe(first);
  });

  it("depois de uma recusa que manda reler o plano, o próximo toque é outro gesto", async () => {
    openOverduePayment.mockRejectedValueOnce(NOTHING_OVERDUE);
    render(<Harness plan={GRACE} />);
    await press(PAY);
    await press(PAY);
    const [first, second] = requestIds(openOverduePayment);
    expect(openOverduePayment).toHaveBeenCalledTimes(2);
    expect(second).not.toBe(first);
  });
});

describe("o diálogo de cancelar a renovação", () => {
  it("reaberto depois de uma recusa, começa sem o aviso da vez anterior", async () => {
    cancelRenewal.mockRejectedValueOnce(RATE_LIMITED);
    await openCancel();
    await press(CONFIRM);
    expect(screen.getByRole("alert")).toBeTruthy();
    await press(KEEP_PRO);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await press(CANCEL);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("enquanto o pedido está a caminho, Escape não fecha e o motivo não muda", async () => {
    cancelRenewal.mockReturnValue(new Promise(() => undefined));
    await openCancel();
    const reason = () =>
      within(screen.getByRole("dialog")).getByRole(
        "textbox"
      ) as HTMLTextAreaElement;
    expect(reason().readOnly).toBe(false);
    await press(CONFIRM);
    expect(reason().readOnly).toBe(true);
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      await Promise.resolve();
    });
    expect(screen.queryByRole("dialog")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Cancelando…" })).toBeTruthy();
  });

  it("cancelada a renovação, o diálogo fecha mesmo antes de o plano ser relido", async () => {
    cancelRenewal.mockResolvedValue({
      accessEndsAt: null,
      result: "cancelled",
    });
    await openCancel();
    await press(CONFIRM);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
