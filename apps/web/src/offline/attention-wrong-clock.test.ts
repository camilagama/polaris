import { describe, expect, it } from "vitest";
import {
  type AttentionItem,
  buildAttention,
  discardWarning,
} from "./attention";
import type { OutboxCommand } from "./outbox/command";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const SALE_DETAIL =
  "O Polaris recusou esta venda porque a data e a hora deste aparelho não batiam quando ela foi feita. Confira o relógio do aparelho e veja se a venda já está no Histórico. Se estiver, só descarte esta. Se não estiver e ela aconteceu, toque em Refazer esta venda e, depois de confirmar a nova, descarte esta.";
const RECORD_DETAIL =
  "O Polaris recusou este registro porque a data e a hora deste aparelho não batiam quando ele foi feito. Confira o relógio do aparelho, faça o registro de novo e descarte este.";
const REDONE_DETAIL =
  "Você já refez esta venda: a venda nova foi confirmada ou guardada neste aparelho. Esta, recusada, pode ser descartada sem perder nada.";
const ACCESS_DETAIL =
  "O acesso deste aparelho ou desta conta mudou: foi removido, revogado ou expirou. Use Sair e entrar de novo com uma conta autorizada; se o acesso não voltar, este registro não poderá ser enviado.";
const ABOUT_ACCESS = /sair e entrar|acesso|removid|revogad|expir/i;

const SINGLE_SALE = {
  items: [{ quantity: 1, variantId: uuid(10) }],
  payment: { method: "cash" },
};
const SPLIT_SALE = {
  items: [{ quantity: 1, variantId: uuid(10) }],
  payments: [
    { amount: "10.00", method: "pix" },
    { amount: "20.00", method: "cash" },
  ],
};

function itemOf(
  type: string,
  {
    code = "invalid_creation_time",
    payload = {},
    redone = false,
  }: { code?: string; payload?: unknown; redone?: boolean } = {}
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
    payload: payload as OutboxCommand["payload"],
    rejection: { at: "2026-10-14T12:32:00.000Z", code },
    seq: 1,
    status: "rejected",
    type,
  };
  const { items } = buildAttention(
    {
      blockedBy: command,
      commands: [command],
      pending: 0,
      rejected: 1,
      sending: 0,
    },
    new Set(redone ? [command.commandId] : [])
  );
  expect(items).toHaveLength(1);
  return items[0] as AttentionItem;
}

const RECORDS = [
  "customer.create",
  "customer.update",
  "product.create",
  "stock.receive",
  "stock.count",
  "stock.write_off",
];

const EVERY_CARD = [
  { payload: SINGLE_SALE, redone: false, type: "sale.confirm" },
  { payload: SINGLE_SALE, redone: true, type: "sale.confirm" },
  { payload: SPLIT_SALE, redone: false, type: "sale.confirm" },
  { payload: SPLIT_SALE, redone: true, type: "sale.confirm" },
  ...RECORDS.map((type) => ({ payload: {}, redone: false, type })),
];

describe("a refusal for the date and time of the device", () => {
  it.each([
    ["of one payment", SINGLE_SALE],
    ["in parts", SPLIT_SALE],
  ])("offers to redo a sale %s before discarding it", (_label, payload) => {
    expect(itemOf("sale.confirm", { payload })).toMatchObject({
      actions: ["redo_sale", "discard"],
      cause: "wrong_clock",
      detail: SALE_DETAIL,
    });
  });

  it.each([
    ["of one payment", SINGLE_SALE],
    ["in parts", SPLIT_SALE],
  ])("only discards a sale %s that was already redone", (_label, payload) => {
    expect(itemOf("sale.confirm", { payload, redone: true })).toMatchObject({
      actions: ["discard"],
      detail: REDONE_DETAIL,
    });
  });

  it.each(RECORDS)("asks to register a refused %s again", (type) => {
    expect(itemOf(type)).toMatchObject({
      actions: ["discard"],
      cause: "wrong_clock",
      detail: RECORD_DETAIL,
    });
  });

  it.each(EVERY_CARD)(
    "says nothing about access on the card of $type (redone: $redone)",
    ({ payload, redone, type }) => {
      const item = itemOf(type, { payload, redone });
      expect(item.actions).not.toContain("sign_in_again");
      expect(item.detail).not.toMatch(ABOUT_ACCESS);
      expect(discardWarning(item)).not.toMatch(ABOUT_ACCESS);
    }
  );

  it.each([
    ["of one payment", SINGLE_SALE],
    ["in parts", SPLIT_SALE],
  ])(
    "warns to check the Histórico before discarding a sale %s that was not redone",
    (_label, payload) => {
      expect(discardWarning(itemOf("sale.confirm", { payload }))).toBe(
        "A venda será apagada deste aparelho e os itens não ficam guardados. Confira o Histórico antes: se ela já está lá, pode descartar. Se não está e ela aconteceu, use Refazer esta venda antes."
      );
    }
  );

  it.each(["capability_not_in_lease", "lease_invalid", "wrong_device"])(
    "keeps the words and actions of %s",
    (code) => {
      expect(
        itemOf("sale.confirm", { code, payload: SINGLE_SALE })
      ).toMatchObject({
        actions: ["sign_in_again", "discard"],
        cause: "authorization_revoked",
        detail: ACCESS_DETAIL,
      });
    }
  );
});
