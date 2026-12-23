import { describe, expect, it } from "vitest";
import {
  AMOUNT_PATTERN,
  amountChangedText,
  environmentLine,
  IN_PROGRESS,
  OUTCOME_NOT_RECORDED,
  RESULT_TEXT,
} from "./refund-words";

describe("the amount the page accepts to refund", () => {
  it.each(["0.00", "49.90", "1234567.00", "999999999.99"])(
    "takes %s",
    (amount) => {
      expect(AMOUNT_PATTERN.test(amount)).toBe(true);
    }
  );

  it.each(["-5.00", "R$ 5.00", "5.000", "5.00 BRL", "007.00"])(
    "refuses %s",
    (amount) => {
      expect(AMOUNT_PATTERN.test(amount)).toBe(false);
    }
  );
});

describe("what the billing area says", () => {
  it("never calls an unknown environment production", () => {
    expect(environmentLine("unknown")).toBe("não informado");
  });

  it("says the amount is no longer recorded instead of showing none", () => {
    expect(amountChangedText(null, false)).toBe(
      "O valor da cobrança em vigor mudou desde a leitura e não está mais registrado. Nada foi feito."
    );
  });

  it("says until when the paid access goes after a cancellation", () => {
    expect(
      RESULT_TEXT.cancelled({ accessUntil: "30/11/2026", amount: "" })
    ).toBe(
      "Renovação cancelada no provedor. O acesso já pago continua até 30/11/2026."
    );
  });

  it("says nothing was done while another billing action runs", () => {
    expect(IN_PROGRESS).toBe(
      "Outra ação de cobrança desta loja está em andamento (do dono ou de outro comando). Nada foi feito agora. Tente de novo em alguns instantes."
    );
  });

  it("asks not to repeat an action done without its outcome in the audit", () => {
    expect(OUTCOME_NOT_RECORDED).toBe(
      "A ação foi feita, mas o registro do resultado na auditoria não foi confirmado. O pedido ficou registrado. Não repita a ação; avise a engenharia."
    );
  });
});
