import { describe, expect, it } from "vitest";
import { commandRefusal } from "./subscription-commands-model";
import { OWNER_ONLY_TEXT, RATE_LIMITED_TEXT } from "./subscription-model";

const FAULTS = [
  [500, "INTERNAL_SERVER_ERROR"],
  [502, "BAD_GATEWAY"],
  [503, "SERVICE_UNAVAILABLE"],
  [504, "GATEWAY_TIMEOUT"],
] as const;

const OVERDUE_PAGE_FAILED =
  "Não conseguimos abrir a página de pagamento agora. Nada foi cobrado. Tente novamente em alguns minutos.";

const OWN_TEXTS = [
  [
    "command_in_progress",
    "Já tem um pedido em andamento. Espere alguns segundos e tente novamente.",
    { reread: false, retry: true },
  ],
  [
    "billing_command_rate_limited",
    RATE_LIMITED_TEXT,
    { reread: false, retry: true },
  ],
  ["billing_manage_required", OWNER_ONLY_TEXT, { reread: false, retry: false }],
  [
    "billing_audit_unavailable",
    "Não conseguimos confirmar o pedido. Tente novamente: ele não é feito duas vezes.",
    { reread: false, retry: true },
  ],
  [
    "no_overdue_payment",
    "Não há cobrança pendente para pagar aqui. Atualize para ver o plano.",
    { reread: true, retry: false },
  ],
  [
    "billing_not_configured",
    "A assinatura pelo app não está disponível agora. Nada foi cobrado. Tente mais tarde.",
    { reread: false, retry: false },
  ],
  [
    "billing_self_service_off",
    "A assinatura pelo app não está disponível agora. Nada foi cobrado. Tente mais tarde.",
    { reread: false, retry: false },
  ],
] as const;

function failure(status: number, code: string, reason: string) {
  return { code, data: { reason }, status };
}

describe("commandRefusal('overdue') com 5xx e um motivo de texto próprio", () => {
  for (const [status, code] of FAULTS) {
    it.each(OWN_TEXTS)(
      `status ${status}, %s mantém o texto do motivo`,
      (reason, text, flags) => {
        const refusal = commandRefusal(
          "overdue",
          failure(status, code, reason)
        );
        expect(refusal.text).toBe(text);
        expect(refusal.text).not.toBe(OVERDUE_PAGE_FAILED);
        expect(refusal).toMatchObject(flags);
      }
    );
  }

  it.each(FAULTS)(
    "status %i com billing_provider_unavailable segue dizendo que a página não abriu",
    (status, code) => {
      expect(
        commandRefusal(
          "overdue",
          failure(status, code, "billing_provider_unavailable")
        )
      ).toEqual({ reread: false, retry: true, text: OVERDUE_PAGE_FAILED });
    }
  );
});
