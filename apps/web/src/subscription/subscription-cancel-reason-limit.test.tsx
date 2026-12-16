// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { PlanActions } = await import("./subscription-commands");
const { REASON_HINT, REASON_MAX } = await import(
  "./subscription-commands-model"
);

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
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "active",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 26 },
};

const LIMIT_TEXT = "Limite de 500 caracteres; o que passar disso não entra.";
const noop = () => undefined;
const CANCEL_BUTTON = /^Cancelar a renovação$/;
const CONFIRM_BUTTON = "Confirmar o cancelamento";
const REASON_LABEL = /Por que está cancelando/;

function Harness() {
  const [dialog, setDialog] = useState<"cancel" | "refund" | null>("cancel");
  return (
    <PlanActions
      dialog={dialog}
      onDialog={setDialog}
      onOutcome={noop}
      onReread={noop}
      organizationId="org_1"
      outcome={null}
      plan={PLAN}
    />
  );
}

function reasonField() {
  return screen.getByLabelText(REASON_LABEL) as HTMLTextAreaElement;
}

function limitNotices() {
  return screen.queryAllByText(LIMIT_TEXT);
}

function describedBy(field: HTMLElement) {
  return (field.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "");
}

function type(length: number) {
  fireEvent.change(reasonField(), { target: { value: "a".repeat(length) } });
}

afterEach(cleanup);

describe("o motivo do cancelamento avisa quando chega ao limite", () => {
  it("com 499 caracteres não há aviso; com 500 ele aparece, e voltar a 499 o tira", () => {
    render(<Harness />);
    type(REASON_MAX - 1);
    expect(limitNotices()).toHaveLength(0);
    type(REASON_MAX);
    expect(limitNotices()).toHaveLength(2);
    type(REASON_MAX - 1);
    expect(limitNotices()).toHaveLength(0);
  });

  it("colar 800 caracteres deixa 500 no campo e mostra o aviso", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(reasonField());
    await user.paste("b".repeat(800));
    expect(reasonField().value).toHaveLength(REASON_MAX);
    expect(limitNotices()).toHaveLength(2);
  });

  it("o leitor de tela ouve o aviso uma vez, numa região de status que já estava na árvore", () => {
    render(<Harness />);
    const region = screen
      .getAllByRole("status")
      .find((node) => node.className.includes("sr-only"));
    expect(region?.textContent).toBe("");
    type(REASON_MAX);
    expect(region?.textContent).toBe(LIMIT_TEXT);
  });

  it("a dica de dados pessoais fica na tela e no aria-describedby antes, durante e depois do aviso", () => {
    render(<Harness />);
    for (const length of [10, REASON_MAX, REASON_MAX - 1]) {
      type(length);
      const hint = screen.getByText(REASON_HINT);
      expect(hint.id).not.toBe("");
      expect(reasonField().getAttribute("aria-describedby")).toContain(hint.id);
      expect(describedBy(reasonField())).toContain(REASON_HINT);
      expect(describedBy(reasonField()).includes(LIMIT_TEXT)).toBe(
        length === REASON_MAX
      );
    }
  });

  it("o campo não fica inválido e o botão de confirmar continua ligado", () => {
    render(<Harness />);
    type(REASON_MAX);
    expect(reasonField().getAttribute("aria-invalid")).toBeNull();
    expect(reasonField().validity.valid).toBe(true);
    const confirm = screen.getByRole("button", { name: CONFIRM_BUTTON });
    expect(confirm.getAttribute("aria-disabled")).toBeNull();
    expect(confirm.hasAttribute("disabled")).toBe(false);
  });

  it("fechar e reabrir o diálogo começa com o campo vazio e sem aviso", async () => {
    render(<Harness />);
    type(REASON_MAX);
    fireEvent.click(screen.getByRole("button", { name: "Continuar no Pro" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: CANCEL_BUTTON }));
    expect(reasonField().value).toBe("");
    expect(limitNotices()).toHaveLength(0);
    expect(describedBy(reasonField())).not.toContain(LIMIT_TEXT);
  });
});
