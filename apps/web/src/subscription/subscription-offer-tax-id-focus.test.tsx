// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OfferCard } from "./subscription-offer";

const PIX = /^Pix Automático/;
const ignore = () => undefined;

const PLAN: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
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
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 26 },
};

afterEach(cleanup);

describe("o campo CPF ou CNPJ da oferta", () => {
  it("fica de fora da seleção: um número longo se corrige dígito a dígito", () => {
    render(
      <OfferCard
        now={new Date("2026-11-20T15:00:00.000Z")}
        onEdit={ignore}
        onReread={ignore}
        onStart={ignore}
        online
        organizationId="0199c2d0-0000-7000-8000-00000000a001"
        payerDefaults={{ email: "", name: "" }}
        pending={false}
        plan={PLAN}
        refusal={null}
      />
    );
    fireEvent.click(screen.getByRole("radio", { name: PIX }));
    const taxId = screen.getByLabelText<HTMLInputElement>("CPF ou CNPJ");
    fireEvent.change(taxId, { target: { value: "12345678909" } });
    taxId.setSelectionRange(3, 3);
    act(() => taxId.focus());
    expect(taxId.inputMode).toBe("numeric");
    expect([taxId.selectionStart, taxId.selectionEnd]).toEqual([3, 3]);
  });
});
