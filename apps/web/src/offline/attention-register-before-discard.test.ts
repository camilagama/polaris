import { describe, expect, it } from "vitest";
import {
  type AttentionItem,
  buildAttention,
  discardWarning,
} from "./attention";
import type { OutboxCommand } from "./outbox/command";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

function itemOf(
  type: string,
  code: string,
  payload: OutboxCommand["payload"] = {}
): AttentionItem {
  const command: OutboxCommand = {
    attempts: 1,
    baseVersion: null,
    commandId: uuid(1),
    createdAt: "2026-10-14T12:30:00.000Z",
    deviceId: uuid(900),
    lastAttemptAt: "2026-10-14T12:31:00.000Z",
    lease: "lease",
    organizationId: uuid(901),
    payload,
    rejection: { at: "2026-10-14T12:32:00.000Z", code },
    seq: 1,
    status: "rejected",
    type,
  };
  const { items } = buildAttention({
    blockedBy: command,
    commands: [command],
    pending: 0,
    rejected: 1,
    sending: 0,
  });
  expect(items).toHaveLength(1);
  return items[0] as AttentionItem;
}

const inParts = (first: number, second: number) => ({
  payments: [
    { paymentProfile: { expectedVersion: 1, id: uuid(first) } },
    { paymentProfile: { expectedVersion: 1, id: uuid(second) } },
  ],
});

describe("a sale of one payment refused for its payment profile", () => {
  it.each([
    [
      "payment_profile_changed",
      "A forma de receber desta venda mudou (taxas ou prazo) depois que este aparelho a viu. Toque em Reenviar sem forma de receber (taxas e prazo ficam desconhecidos). Ou registre a venda de novo com a forma de receber atual e, depois, descarte esta.",
    ],
    [
      "payment_profile_unavailable",
      "A forma de receber desta venda foi arquivada ou removida. Toque em Reenviar sem forma de receber (taxas e prazo ficam desconhecidos). Ou registre a venda de novo com outra forma de receber e, depois, descarte esta.",
    ],
  ])("%s asks to register again before discarding", (code, detail) => {
    const item = itemOf("sale.confirm", code);
    expect(item.detail).toBe(detail);
    expect(item.detail).not.toContain("descarte e refaça");
    expect(item.actions).toEqual(["resubmit_without_profile", "discard"]);
  });
});

describe("a sale in parts refused for a payment profile keeps its texts", () => {
  const REDO =
    "Toque em Refazer esta venda: as duas partes voltam a Vender com as formas de receber atuais, para você revisar a prévia de cada uma, e depois de confirmar a nova você descarta esta.";

  it.each([
    [
      "payment_profile_changed",
      "mudou (taxas ou prazo) depois que este aparelho a viu",
    ],
    ["payment_profile_unavailable", "foi arquivada ou removida"],
  ])(
    "%s, when the device knows the parts and when it does not",
    (code, what) => {
      expect(itemOf("sale.confirm", code, inParts(801, 801)).detail).toBe(
        `A forma de receber das duas partes desta venda ${what}, e a venda inteira foi recusada. ${REDO} Ou toque em Reenviar sem forma de receber: as taxas e o prazo das duas partes ficam desconhecidos.`
      );
      expect(itemOf("sale.confirm", code, inParts(801, 802)).detail).toBe(
        `A forma de receber de uma das partes desta venda ${what}, e a venda inteira foi recusada. ${REDO}`
      );
    }
  );
});

const ID_REUSED_DETAIL =
  "O Polaris já recebeu um registro com a identificação desta venda, com outros dados ou de outra conta. Confira o Histórico antes de registrar qualquer coisa de novo. Se a venda já está lá, é só descartar esta.";

describe("a refusal for an identification the server already received", () => {
  it.each([
    ["of one payment", {}],
    ["in parts", inParts(801, 802)],
  ])(
    "a sale %s says to check the Histórico and only discards",
    (_, payload) => {
      expect(
        itemOf("sale.confirm", "command_id_reused", payload)
      ).toMatchObject({ actions: ["discard"], detail: ID_REUSED_DETAIL });
    }
  );

  it("warns before discarding as the sale's command conflict does", () => {
    const warning = discardWarning(itemOf("sale.confirm", "command_id_reused"));
    expect(warning).toBe(
      discardWarning(itemOf("sale.confirm", "sale_command_conflict"))
    );
    expect(warning).not.toContain("registre a venda de novo");
  });

  it.each([
    ["customer.create", "O cliente será apagado deste aparelho."],
    [
      "customer.update",
      "A alteração será apagada deste aparelho. O cadastro continua como está no Polaris.",
    ],
    [
      "product.create",
      "O produto e o estoque de abertura digitados serão apagados deste aparelho.",
    ],
    [
      "stock.receive",
      "Este movimento de estoque será apagado deste aparelho e não será registrado.",
    ],
  ])("leaves a %s as an unknown refusal", (type, warning) => {
    const item = itemOf(type, "command_id_reused");
    expect(item).toMatchObject({
      actions: ["discard"],
      cause: "other",
      detail:
        "O Polaris recusou este registro. Refaça o registro com os dados atuais e descarte este.",
    });
    expect(discardWarning(item)).toBe(warning);
  });
});
