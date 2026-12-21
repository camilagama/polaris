import { describe, expect, it } from "vitest";
import { buildRefundWindowView, type RawRefundWindow } from "./refund-window";

const sp = (local: string) => new Date(`${local}-03:00`);

const paid: RawRefundWindow = {
  accessEndsAt: sp("2026-11-10T09:00:00"),
  cancelAtPeriodEnd: false,
  currentChargeAmount: "24.90",
  firstChargeAmount: "24.90",
  firstChargeAt: sp("2026-10-10T15:30:00"),
  method: "pix_automatic",
  now: sp("2026-10-12T09:00:00"),
  refundRequestedAt: null,
  revokedReason: null,
  revokedThrough: null,
  state: "active",
};

const here = { refundsHere: true };

describe("o motivo da revogação segue do banco para a leitura", () => {
  it("depois de um chargeback com a renovação cancelada, mostra até quando o acesso pago corre e quando assinar de novo", () => {
    const view = buildRefundWindowView(
      {
        ...paid,
        cancelAtPeriodEnd: true,
        revokedReason: "chargeback",
        revokedThrough: sp("2026-11-10T09:00:00"),
      },
      here
    );
    expect(view.renewal).toEqual({
      accessUntil: "2026-11-10T12:00:00.000Z",
      renewsOn: null,
      resubscribeFrom: "2026-11-10T12:00:00.000Z",
      status: "cancelled",
    });
    expect(view.refundable).toBe(false);
  });

  it("depois de uma disputa ganha, a janela de arrependimento continua valendo", () => {
    const view = buildRefundWindowView(
      {
        ...paid,
        revokedReason: "won",
        revokedThrough: sp("2026-11-10T09:00:00"),
      },
      here
    );
    expect(view.refundable).toBe(true);
  });
});

describe("o pedido de reembolso do dono", () => {
  it("devolve o instante do pedido, junto com o limite para completá-lo", () => {
    const view = buildRefundWindowView(
      { ...paid, refundRequestedAt: sp("2026-10-11T10:00:00") },
      here
    );
    expect(view.refundRequestedAt).toBe("2026-10-11T13:00:00.000Z");
    expect(view.request).toEqual({
      at: "2026-10-11T13:00:00.000Z",
      completable: true,
      completableUntil: "2026-10-14T13:00:00.000Z",
    });
  });
});
