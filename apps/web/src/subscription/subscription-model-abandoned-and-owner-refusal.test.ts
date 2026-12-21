import type { BillingPlanView } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  abandonedCheckoutText,
  checkoutRefusal,
  OWNER_ONLY_TEXT,
  readRefusal,
} from "./subscription-model";

const NOT_CHARGED_WITH_TRIAL =
  "O pagamento não foi feito e nada foi cobrado. Seu teste grátis continua disponível.";
const NOT_CHARGED = "O pagamento não foi feito e nada foi cobrado.";

function rpcError(code: string, reason: string) {
  return { code, data: { reason }, message: "" };
}

function plan(overrides: Partial<BillingPlanView> = {}): BillingPlanView {
  return {
    accessEndsAt: null,
    cycleMonths: null,
    kept: { historyMonths: 3, products: 18, sales: 47 },
    limits: { goals: 1, images: 30, variants: 50 },
    method: null,
    nextCharge: null,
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
    state: "free",
    trialAvailable: true,
    usage: { goals: 1, images: 12, variants: 38 },
    ...overrides,
  };
}

describe("subscription-model: aviso de pagamento abandonado e recusa de quem não é dono", () => {
  describe.each(["cancelada", "expirada"] as const)(
    "retorno %s",
    (returned) => {
      describe.each(["free", "free_over_limit", "trial_setup"] as const)(
        "loja no estado %s",
        (state) => {
          it("com o teste grátis disponível, avisa que nada foi cobrado e que o teste continua", () => {
            expect(
              abandonedCheckoutText(
                returned,
                plan({ state, trialAvailable: true })
              )
            ).toBe(NOT_CHARGED_WITH_TRIAL);
          });

          it("sem o teste grátis, avisa só que nada foi cobrado", () => {
            expect(
              abandonedCheckoutText(
                returned,
                plan({ state, trialAvailable: false })
              )
            ).toBe(NOT_CHARGED);
          });
        }
      );
    }
  );

  describe("sem aviso", () => {
    it.each([null, "concluida"] as const)(
      "o retorno %s não gera aviso",
      (returned) => {
        expect(abandonedCheckoutText(returned, plan())).toBeNull();
      }
    );

    it.each(["active", "grace"] as const)(
      "a loja no estado %s não recebe o aviso mesmo com retorno cancelada ou expirada",
      (state) => {
        expect(abandonedCheckoutText("cancelada", plan({ state }))).toBeNull();
        expect(abandonedCheckoutText("expirada", plan({ state }))).toBeNull();
      }
    );
  });

  describe("quem não é dono", () => {
    const refused = rpcError("FORBIDDEN", "billing_manage_required");

    it("ao assinar, não oferece Atualizar nem Tentar de novo e diz que só o dono assina", () => {
      expect(checkoutRefusal(refused)).toEqual({
        reread: false,
        retry: false,
        text: OWNER_ONLY_TEXT,
      });
    });

    it("ao ler o plano, não oferece Tentar novamente e diz o mesmo texto", () => {
      const refusal = readRefusal(refused);
      expect(refusal.reread).toBe(false);
      expect(refusal.retry).toBe(false);
      expect(refusal.text).toBe(OWNER_ONLY_TEXT);
    });
  });
});
