import { describe, expect, it } from "vitest";
import {
  ATTENTION_DATA_CODES,
  type AttentionItem,
  buildAttention,
  discardWarning,
} from "./attention";
import type { OutboxCommand } from "./outbox/command";
import type { OutboxSnapshot } from "./outbox/outbox";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

function refused(type: string, code: string | null, seq = 1): OutboxCommand {
  return {
    attempts: 1,
    baseVersion: null,
    commandId: uuid(seq),
    createdAt: "2026-10-14T12:30:00.000Z",
    deviceId: uuid(900),
    lastAttemptAt: "2026-10-14T12:31:00.000Z",
    lease: "lease",
    organizationId: uuid(901),
    payload: {},
    rejection: code === null ? null : { at: "2026-10-14T12:32:00.000Z", code },
    seq,
    status: "rejected",
    type,
  };
}

function snapshotOf(command: OutboxCommand): OutboxSnapshot {
  return {
    blockedBy: command,
    commands: [command],
    pending: 0,
    rejected: 1,
    sending: 0,
  };
}

function itemOf(
  type: string,
  code: string | null,
  redone: ReadonlySet<string> = new Set()
): AttentionItem {
  const command = refused(type, code);
  const { items } = buildAttention(snapshotOf(command), redone);
  expect(items).toHaveLength(1);
  return items[0] as AttentionItem;
}

const CAUSE_OF_CODE: [string, string][] = [
  ["category_unavailable", "unavailable"],
  ["command_id_reused", "sale_conflict"],
  ["command_too_old", "command_too_old"],
  ["customer_id_conflict", "id_conflict"],
  ["customer_not_found", "unavailable"],
  ["customer_version_conflict", "version_conflict"],
  ["insufficient_stock", "insufficient_stock"],
  ["inventory_version_conflict", "version_conflict"],
  ["payment_profile_changed", "profile_changed"],
  ["payment_profile_unavailable", "profile_unavailable"],
  ["product_deleted", "unavailable"],
  ["product_id_conflict", "id_conflict"],
  ["sale_command_conflict", "sale_conflict"],
  ["sale_occurred_too_old", "sale_too_old"],
  ["sale_product_unavailable", "unavailable"],
  ["sku_conflict", "sku_conflict"],
  ["variant_not_found", "unavailable"],
];

describe("the cause of each refusal code", () => {
  it("covers exactly the data codes of the production table", () => {
    const codes = CAUSE_OF_CODE.map(([code]) => code);
    expect(new Set(codes).size).toBe(codes.length);
    expect([...codes].sort()).toEqual([...ATTENTION_DATA_CODES].sort());
  });

  it.each(CAUSE_OF_CODE)("%s is %s", (code, cause) => {
    const type = cause === "sale_conflict" ? "sale.confirm" : "product.create";
    expect(itemOf(type, code)).toMatchObject({ cause, code });
  });

  it.each(["product.create", "customer.create", "stock.receive"])(
    "leaves a %s with the sale's command conflict as an unknown refusal",
    (type) => {
      expect(itemOf(type, "sale_command_conflict")).toMatchObject({
        actions: ["discard"],
        cause: "other",
        detail: OTHER_DETAIL,
      });
    }
  );

  it("calls a code it does not know, and a refusal without a code, other", () => {
    expect(itemOf("product.create", "something_new")).toMatchObject({
      cause: "other",
      code: "something_new",
    });
    expect(itemOf("product.create", null)).toMatchObject({
      cause: "other",
      code: "rejected",
    });
  });
});

const OTHER_DETAIL =
  "O Polaris recusou este registro. Refaça o registro com os dados atuais e descarte este.";
const ID_CONFLICT_DETAIL =
  "Este registro colidiu com outro que já existe. Cadastre de novo e descarte este.";

const SALE_CONFLICT_DETAIL =
  "O Polaris já registrou uma venda com a identificação desta, com dados diferentes. Confira o Histórico antes de registrar qualquer coisa de novo. Se a venda já está lá, é só descartar esta.";

const DETAILS: {
  actions: string[];
  code: string | null;
  detail: string;
  label: string;
  type: string;
}[] = [
  {
    actions: ["resubmit", "discard"],
    code: "insufficient_stock",
    detail:
      "O estoque do Polaris não cobre esta venda: o saldo mudou enquanto este aparelho estava sem conexão. Dê entrada no que falta e toque em Reenviar venda, ou descarte se a venda não aconteceu.",
    label: "insufficient_stock in a sale",
    type: "sale.confirm",
  },
  {
    actions: ["discard"],
    code: "insufficient_stock",
    detail:
      "O estoque do Polaris é menor do que este aparelho mostrava, então a baixa não foi registrada. Confira o saldo atual, registre de novo se ainda fizer sentido e descarte esta.",
    label: "insufficient_stock in a stock movement",
    type: "stock.write_off",
  },
  {
    actions: ["discard"],
    code: "customer_version_conflict",
    detail:
      "Este cliente foi alterado em outro lugar depois que este aparelho o viu; nada foi sobrescrito. Confira o cadastro atual, edite de novo se ainda fizer sentido e descarte esta alteração.",
    label: "version_conflict in a customer update",
    type: "customer.update",
  },
  {
    actions: ["discard"],
    code: "inventory_version_conflict",
    detail:
      "O saldo mudou depois da contagem: outro aparelho moveu o estoque. Conte de novo com o saldo atual e descarte esta contagem.",
    label: "version_conflict in a stock count",
    type: "stock.count",
  },
  {
    actions: ["discard"],
    code: "sku_conflict",
    detail:
      "Outro produto já usa este SKU. Crie o produto de novo com outro SKU e descarte este cadastro.",
    label: "sku_conflict in a product",
    type: "product.create",
  },
  {
    actions: ["discard"],
    code: "customer_id_conflict",
    detail: ID_CONFLICT_DETAIL,
    label: "id_conflict in a customer",
    type: "customer.create",
  },
  {
    actions: ["discard"],
    code: "product_id_conflict",
    detail: ID_CONFLICT_DETAIL,
    label: "id_conflict in a product",
    type: "product.create",
  },
  {
    actions: ["discard"],
    code: "customer_not_found",
    detail:
      "Este cliente não existe mais nesta loja, então a alteração não vale. Descarte-a.",
    label: "unavailable in a customer update",
    type: "customer.update",
  },
  {
    actions: ["resubmit", "discard"],
    code: "sale_product_unavailable",
    detail:
      "Um produto desta venda não está mais disponível (arquivado ou removido). Restaure-o e toque em Reenviar venda, ou descarte a venda.",
    label: "unavailable in a sale",
    type: "sale.confirm",
  },
  {
    actions: ["discard"],
    code: "product_deleted",
    detail:
      "O produto ou a categoria deste registro não está mais disponível. Restaure-o, refaça o registro e descarte este.",
    label: "unavailable in a product",
    type: "product.create",
  },
  {
    actions: ["discard"],
    code: "command_too_old",
    detail:
      "Este registro tem mais de 90 dias, e o Polaris já não reconhece um reenvio. Confira se ele já entrou (vendas, estoque ou cadastro) e só então descarte.",
    label: "command_too_old",
    type: "product.create",
  },
  {
    actions: ["discard"],
    code: "sale_occurred_too_old",
    detail:
      "Esta venda é mais antiga que a janela de registros retroativos e não pode ser enviada como está. Registre a venda de outra forma e descarte esta.",
    label: "sale_too_old",
    type: "sale.confirm",
  },
  {
    actions: ["discard"],
    code: "sale_command_conflict",
    detail: SALE_CONFLICT_DETAIL,
    label: "sale_conflict",
    type: "sale.confirm",
  },
  {
    actions: ["discard"],
    code: "something_new",
    detail: OTHER_DETAIL,
    label: "other",
    type: "product.create",
  },
  {
    actions: ["discard"],
    code: null,
    detail: OTHER_DETAIL,
    label: "other, without a code",
    type: "customer.create",
  },
];

describe("what each refusal says and offers", () => {
  it.each(DETAILS)("$label", ({ actions, code, detail, type }) => {
    const item = itemOf(type, code);
    expect({ actions: item.actions, detail: item.detail }).toEqual({
      actions,
      detail,
    });
  });

  it("says a different thing for each cause, and for a sale and a movement", () => {
    const distinct = new Set(
      DETAILS.filter(({ code }) => code !== "customer_id_conflict").map(
        ({ detail }) => detail
      )
    );
    expect(distinct.size).toBe(DETAILS.length - 2);
  });
});

describe("what discarding says it will erase", () => {
  const warningsOf = () => ({
    customer: discardWarning(itemOf("customer.create", "customer_id_conflict")),
    customerUpdate: discardWarning(
      itemOf("customer.update", "customer_version_conflict")
    ),
    product: discardWarning(itemOf("product.create", "sku_conflict")),
    saleRedone: discardWarning(
      itemOf("sale.confirm", "insufficient_stock", new Set([uuid(1)]))
    ),
    saleWithoutRedo: discardWarning(
      itemOf("sale.confirm", "insufficient_stock")
    ),
    saleWithRedo: discardWarning(
      itemOf("sale.confirm", "authorization_revoked")
    ),
    stock: discardWarning(itemOf("stock.count", "inventory_version_conflict")),
  });

  it("offers Refazer esta venda to the sale that has it, and not to the other", () => {
    expect(itemOf("sale.confirm", "authorization_revoked").actions).toContain(
      "redo_sale"
    );
    expect(itemOf("sale.confirm", "insufficient_stock").actions).not.toContain(
      "redo_sale"
    );
  });

  it("writes one literal sentence for each situation", () => {
    expect(warningsOf()).toEqual({
      customer: "O cliente será apagado deste aparelho.",
      customerUpdate:
        "A alteração será apagada deste aparelho. O cadastro continua como está no Polaris.",
      product:
        "O produto e o estoque de abertura digitados serão apagados deste aparelho.",
      saleRedone:
        "Esta venda recusada será apagada deste aparelho. A venda refeita já está registrada ou guardada e não muda.",
      saleWithoutRedo:
        "A venda será apagada deste aparelho e não será registrada. Confirme só se ela não aconteceu.",
      saleWithRedo:
        "A venda será apagada deste aparelho e não será registrada. Se ela aconteceu, use Refazer esta venda antes: depois do descarte os itens não ficam guardados. Confirme só se ela não aconteceu.",
      stock:
        "Este movimento de estoque será apagado deste aparelho e não será registrado.",
    });
  });

  it("keeps the seven sentences different from each other", () => {
    expect(new Set(Object.values(warningsOf())).size).toBe(7);
  });
});

const REGISTER_AGAIN_WARNING =
  "A venda será apagada deste aparelho e os itens não ficam guardados. Se ela aconteceu, registre a venda de novo antes de descartar.";
const TOO_OLD_TO_RESEND_WARNING =
  "A venda será apagada deste aparelho e os itens não ficam guardados. Confirme só se ela já está no Histórico, se você já a registrou de novo ou se ela não aconteceu.";
const DID_NOT_HAPPEN_WARNING =
  "A venda será apagada deste aparelho e não será registrada. Confirme só se ela não aconteceu.";

describe("what discarding a refused sale without the redo asks for", () => {
  it.each([
    "payment_profile_changed",
    "payment_profile_unavailable",
    "sale_occurred_too_old",
    "customer_id_conflict",
    "product_id_conflict",
    "invalid_payload",
    "something_new",
    null,
  ])("%s asks to register the sale again before discarding", (code) => {
    expect(discardWarning(itemOf("sale.confirm", code))).toBe(
      REGISTER_AGAIN_WARNING
    );
  });

  it("sale_command_conflict asks to check the Histórico, never to register again", () => {
    const warning = discardWarning(
      itemOf("sale.confirm", "sale_command_conflict")
    );
    expect(warning).toBe(
      "A venda será apagada deste aparelho e os itens não ficam guardados. Confira o Histórico antes: se ela já está lá, não registre de novo."
    );
    expect(warning).not.toContain("registre a venda de novo");
  });

  it("a sale in parts with the command conflict has the same card, only Descartar", () => {
    const command: OutboxCommand = {
      ...refused("sale.confirm", "sale_command_conflict"),
      payload: { payments: [{}, {}] },
    };
    const [item] = buildAttention(snapshotOf(command)).items;
    expect(item).toMatchObject({
      actions: ["discard"],
      detail: SALE_CONFLICT_DETAIL,
    });
  });

  it("command_too_old lists the three ways the sale can be safe to discard", () => {
    expect(discardWarning(itemOf("sale.confirm", "command_too_old"))).toBe(
      TOO_OLD_TO_RESEND_WARNING
    );
  });

  it.each([
    "insufficient_stock",
    "sale_product_unavailable",
    "variant_not_found",
    "product_deleted",
    "entitlement_changed",
    "session_changed",
    "capability_not_in_lease",
    "invalid_creation_time",
    "lease_invalid",
    "wrong_device",
  ])("%s still asks to confirm only if it did not happen", (code) => {
    expect(discardWarning(itemOf("sale.confirm", code))).toBe(
      DID_NOT_HAPPEN_WARNING
    );
  });

  it.each(["command_too_old", "sale_occurred_too_old", "something_new"])(
    "%s already redone keeps the redone sentence",
    (code) => {
      expect(
        discardWarning(itemOf("sale.confirm", code, new Set([uuid(1)])))
      ).toBe(
        "Esta venda recusada será apagada deste aparelho. A venda refeita já está registrada ou guardada e não muda."
      );
    }
  );
});
