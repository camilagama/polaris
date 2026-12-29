import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { formatShortInstant } from "../lib/format";
import { signOfflineLease } from "../lib/offline-lease-token";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import { SALE_METHOD_CARDS } from "../sales/sale-form-model";
import {
  type AttentionItem,
  buildAttention,
  discardAttentionItem,
  discardWarning,
  PART_METHOD_LABELS,
  resubmitAttentionItem,
} from "./attention";
import { createOfflineCustomer } from "./customer-create";
import { updateOfflineCustomer } from "./customer-update";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import { createOfflineProduct } from "./product-create";
import { createOfflineSale, resubmitRejectedSale } from "./sale-confirm";
import { countStockOffline, receiveStockOffline } from "./stock-commands";
import { FakeWriter } from "./test-support";

const SALE_TITLE = /^Venda de R\$ 20,00 · \d{2}\/\d{2}, \d{2}:\d{2}$/;
const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const variantId = "0199c2d0-0000-7000-8000-0000000000b2";
const productId = "0199c2d0-0000-7000-8000-0000000000f1";
const now = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function setup() {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create", "inventory:adjust"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(now.getTime() + 24 * 3_600_000),
      grantId: uuid(900),
      issuedAt: new Date(now.getTime() - 3_600_000),
      organizationId,
      userId,
    }),
    key
  );
  const outbox = new Outbox({
    deviceId,
    now: () => now,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId,
  });
  const writer = new FakeWriter();
  await writer.upsert("variants", [
    {
      id: variantId,
      isDefault: true,
      listPrice: "10.00",
      position: null,
      productId,
      sku: null,
      values: [],
    },
  ]);
  await writer.upsert("inventory", [
    {
      productId,
      quantity: 5,
      updatedAt: now.toISOString(),
      variantId,
      version: 1,
    },
  ]);
  let counter = 0;
  const id = () => {
    counter += 1;
    return uuid(100 + counter);
  };
  const refuse = async (commandId: string, code: string) => {
    await outbox.markSending(commandId);
    await outbox.reject(commandId, code);
  };
  const common = {
    deviceId,
    lease,
    newCommandId: id,
    now: () => now,
    organizationId,
    outbox,
    writer,
  };
  const sale = async () =>
    (
      await createOfflineSale({
        ...common,
        lines: [{ quantity: 2, variantId }],
        payment: { method: "pix" },
        reader: writer,
      })
    ).command;
  const product = async (name: string, sku?: string) =>
    (
      await createOfflineProduct({
        ...common,
        input: { name, sku: sku ?? null },
        newProductId: () => uuid(300 + counter),
        newVariantId: () => uuid(400 + counter),
      })
    ).command;
  const customer = async (name: string) =>
    (
      await createOfflineCustomer({
        ...common,
        input: { name, phone: "1" },
        newCustomerId: () => uuid(500 + counter),
      })
    ).command;
  const customerEdit = async (name: string) =>
    await updateOfflineCustomer({
      current: { id: uuid(700), version: 3 },
      deviceId,
      input: { name, phone: "1" },
      lease,
      newCommandId: id,
      organizationId,
      outbox,
    });
  const stockBase = {
    ...common,
    occurredOn: "2026-10-14",
    reader: writer,
    variantId,
  };
  return {
    customer,
    customerEdit,
    id,
    lease,
    outbox,
    product,
    refuse,
    sale,
    stockBase,
    writer,
  };
}

const itemOf = async (outbox: Outbox, index = 0) =>
  buildAttention(await outbox.snapshot()).items[index] as AttentionItem;

describe("the attention summary", () => {
  it("is empty when nothing was refused, and pending commands alone are not attention", async () => {
    const { outbox, sale } = await setup();
    await sale();
    expect(buildAttention(await outbox.snapshot())).toEqual({
      items: [],
      unlistedRefusals: 0,
      waiting: 1,
      waitingBehind: 0,
    });
  });

  it("explains a sale refused for stock, offers resubmit and discard, and counts what waits behind", async () => {
    const { outbox, refuse, sale } = await setup();
    const refused = await sale();
    await sale();
    await refuse(refused.commandId, "insufficient_stock");

    const summary = buildAttention(await outbox.snapshot());

    expect(summary.waitingBehind).toBe(1);
    expect(summary.items).toHaveLength(1);
    expect(summary.items[0]).toMatchObject({
      actions: ["resubmit", "discard"],
      blocksQueue: true,
      cause: "insufficient_stock",
      code: "insufficient_stock",
      commandId: refused.commandId,
      kind: "sale",
      title: `Venda de R$ 20,00 · ${formatShortInstant(now.toISOString())}`,
    });
    expect(summary.items[0]?.detail).toBe(
      "O estoque do Polaris não cobre esta venda: o saldo mudou enquanto este aparelho estava sem conexão. Dê entrada no que falta e toque em Reenviar venda, ou descarte se a venda não aconteceu."
    );
  });

  it("covers the causes of the plan, each with its own words and actions", async () => {
    const { outbox, product, refuse, stockBase } = await setup();
    const cases: [string, string, string[]][] = [
      ["inventory_version_conflict", "version_conflict", ["discard"]],
      ["sku_conflict", "sku_conflict", ["discard"]],
      [
        "entitlement_changed",
        "entitlement_changed",
        ["open_subscription", "retry"],
      ],
      ["session_changed", "session_changed", ["sign_in_again", "retry"]],
      [
        "authorization_revoked",
        "authorization_revoked",
        ["sign_in_again", "discard"],
      ],
      ["lease_invalid", "authorization_revoked", ["sign_in_again", "discard"]],
      ["command_too_old", "command_too_old", ["discard"]],
      ["something_new", "other", ["discard"]],
    ];
    const details = new Set<string>();
    const queue = async (code: string) => {
      if (code !== "inventory_version_conflict") {
        return await product(`P ${code}`, code);
      }
      const counted = await countStockOffline({
        ...stockBase,
        newCommandId: () => crypto.randomUUID(),
        physicalQuantity: 3,
      });
      return counted.command;
    };
    for (const [code, cause, actions] of cases) {
      // biome-ignore lint/performance/noAwaitInLoops: one refused command at a time
      const queued = await queue(code);
      await refuse(queued.commandId, code);
      const item = await itemOf(outbox, 0);
      expect({ actions: item.actions, cause: item.cause }).toEqual({
        actions,
        cause,
      });
      details.add(item.detail);
      await outbox.discard(queued.commandId);
    }
    expect(details.size).toBeGreaterThanOrEqual(5);
  });

  it("points a plan refusal to Assinatura when the tab exists, and to the support when it does not", async () => {
    const { outbox, product, refuse } = await setup();
    const queued = await product("Camisa", "CAM-E");
    await refuse(queued.commandId, "entitlement_changed");
    const snapshot = await outbox.snapshot();

    const [available] = buildAttention(snapshot, new Set(), {
      subscriptionAvailable: true,
    }).items;
    const [byDefault] = buildAttention(snapshot).items;
    expect(available?.actions).toEqual(["open_subscription", "retry"]);
    expect(available?.detail).toContain("em Ver Assinatura");
    expect(byDefault).toEqual(available);

    const [unavailable] = buildAttention(snapshot, new Set(), {
      subscriptionAvailable: false,
    }).items;
    expect(unavailable?.actions).toEqual(["retry"]);
    expect(unavailable?.detail).toBe(
      `O plano desta loja não permite mais este registro; nada foi perdido. Regularize o plano com o suporte (${SUPPORT_EMAIL}) e toque em Tentar novamente.`
    );
    expect(unavailable?.cause).toBe("entitlement_changed");
  });

  it("never offers anything that forces the sync, and resubmit only for a sale that can recover", async () => {
    const { outbox, product, refuse, sale } = await setup();
    const tooOld = await sale();
    await refuse(tooOld.commandId, "sale_occurred_too_old");
    expect((await itemOf(outbox)).actions).toEqual(["discard"]);
    await outbox.discard(tooOld.commandId);

    const dup = await product("Camiseta", "CAM");
    await refuse(dup.commandId, "sku_conflict");
    const item = await itemOf(outbox);
    expect(item.actions).not.toContain("resubmit");
    const { items } = buildAttention(await outbox.snapshot());
    for (const shown of items) {
      expect(JSON.stringify(shown).toLowerCase()).not.toContain("forc");
    }
  });

  it("titles stock movements and customers by what they are", async () => {
    const { outbox, customer, refuse, stockBase } = await setup();
    const received = await receiveStockOffline({
      ...stockBase,
      newCommandId: () => crypto.randomUUID(),
      quantity: 7,
      unitCost: "1",
    });
    await refuse(received.command.commandId, "variant_not_found");
    expect((await itemOf(outbox)).title).toBe("Entrada de estoque: 7");
    await outbox.discard(received.command.commandId);
    const ana = await customer("Ana");
    await refuse(ana.commandId, "customer_id_conflict");
    expect((await itemOf(outbox)).title).toBe("Cliente Ana");
    expect((await itemOf(outbox)).cause).toBe("id_conflict");
  });

  it("writes the quantity of a refused stock movement with the thousands dot", async () => {
    const { outbox, refuse, stockBase } = await setup();
    const received = await receiveStockOffline({
      ...stockBase,
      newCommandId: () => crypto.randomUUID(),
      quantity: 1234,
      unitCost: "1",
    });
    await refuse(received.command.commandId, "variant_not_found");
    expect((await itemOf(outbox)).title).toBe("Entrada de estoque: 1.234");
  });
});

describe("resolving an item", () => {
  it("discards a refused customer with its local row, a product with its rows, and a stock movement", async () => {
    const { customer, outbox, product, refuse, stockBase, writer } =
      await setup();
    const ana = await customer("Ana");
    const camisa = await product("Camisa", "CAM");
    const received = (
      await receiveStockOffline({
        ...stockBase,
        newCommandId: () => crypto.randomUUID(),
        quantity: 1,
        unitCost: "1",
      })
    ).command;
    await refuse(ana.commandId, "customer_id_conflict");
    expect(writer.data.customers.size).toBe(1);
    await discardAttentionItem(await itemOf(outbox), { outbox, writer });
    expect(writer.data.customers.size).toBe(0);

    await refuse(camisa.commandId, "sku_conflict");
    await discardAttentionItem(await itemOf(outbox), { outbox, writer });
    expect(writer.data.products.size).toBe(0);

    await refuse(received.commandId, "variant_not_found");
    await discardAttentionItem(await itemOf(outbox), { outbox, writer });
    expect((await outbox.snapshot()).commands).toEqual([]);
  });

  it("discards a refused product whose payload cannot be read, and the queue moves on", async () => {
    const { customer, lease, outbox, refuse, writer } = await setup();
    const broken = await outbox.enqueue({
      baseVersion: null,
      commandId: uuid(990),
      deviceId,
      lease,
      organizationId,
      payload: null as never,
      type: "product.create",
    });
    const ana = await customer("Ana");
    await refuse(broken.commandId, "invalid_payload");
    const item = await itemOf(outbox);
    expect(item).toMatchObject({
      commandId: broken.commandId,
      kind: "product",
    });
    expect(await outbox.next()).toBeNull();

    await discardAttentionItem(item, { outbox, writer });

    expect((await outbox.snapshot()).commands.map((c) => c.commandId)).toEqual([
      ana.commandId,
    ]);
    expect((await outbox.next())?.commandId).toBe(ana.commandId);
  });

  it("resubmits a refused sale as a new command and refuses actions the item does not offer", async () => {
    const { lease, outbox, refuse, sale, writer } = await setup();
    const refused = await sale();
    await refuse(refused.commandId, "insufficient_stock");
    const item = await itemOf(outbox);

    await resubmitAttentionItem(item, { lease, outbox });

    const after = await outbox.snapshot();
    expect(after.commands).toHaveLength(1);
    expect(after.commands[0]?.commandId).not.toBe(refused.commandId);
    expect(after.commands[0]?.status).toBe("pending");

    const account = { ...item, actions: ["sign_in_again" as const] };
    await expect(
      discardAttentionItem(account, { outbox, writer })
    ).rejects.toThrow("action_not_available");
    await expect(
      resubmitAttentionItem(account, { lease, outbox })
    ).rejects.toThrow("action_not_available");
  });

  it("sends the very same command again after a refusal that was only about the plan", async () => {
    const { lease, outbox, refuse, sale } = await setup();
    const refused = await sale();
    await refuse(refused.commandId, "entitlement_changed");
    const item = await itemOf(outbox);
    expect(item.actions).toContain("retry");

    await resubmitAttentionItem(item, { lease, outbox });

    const after = await outbox.snapshot();
    expect(after.commands).toHaveLength(1);
    expect(after.commands[0]?.commandId).toBe(refused.commandId);
    expect(after.commands[0]?.status).toBe("pending");
    expect(after.commands[0]?.rejection).toBeNull();
  });

  it("keeps the command, with the same ID, after another account's session sent it", async () => {
    const { lease, outbox, refuse, sale } = await setup();
    const refused = await sale();
    await refuse(refused.commandId, "session_changed");
    const item = await itemOf(outbox);
    expect(item.cause).toBe("session_changed");
    expect(item.actions).toEqual(["sign_in_again", "retry"]);
    expect(item.actions).not.toContain("discard");

    await resubmitAttentionItem(item, { lease, outbox });

    const after = await outbox.snapshot();
    expect(after.commands).toHaveLength(1);
    expect(after.commands[0]?.commandId).toBe(refused.commandId);
    expect(after.commands[0]?.status).toBe("pending");
  });

  it("says a sale refused as authorization_revoked is not sent by itself, and never says the access may come back", async () => {
    const { outbox, refuse, sale } = await setup();
    const refused = await sale();
    await refuse(refused.commandId, "authorization_revoked");

    const item = await itemOf(outbox);

    expect(item.title).toBe(
      `Venda de R$ 20,00 · ${formatShortInstant(now.toISOString())}`
    );
    expect(item.detail).toBe(
      "O Polaris recusou esta venda porque a permissão deste aparelho mudou. Ela não é enviada sozinha. Se a venda aconteceu, toque em Refazer esta venda e, depois de confirmar a nova, descarte esta. Se o seu acesso mudou, use Sair e entrar de novo."
    );
    expect(item.detail).not.toContain("não o recebeu");
    expect(item.detail).not.toContain("se o acesso não voltar");
    expect(item.actions).toEqual(["redo_sale", "sign_in_again", "discard"]);
    expect(item.redone).toBe(false);
    expect(item.detail).not.toContain("registre a venda de novo e depois");
  });

  it("offers only the discard of the refused sale, said as such, once the new sale exists", async () => {
    const { outbox, refuse, sale } = await setup();
    const refused = await sale();
    await refuse(refused.commandId, "authorization_revoked");

    const [item] = buildAttention(
      await outbox.snapshot(),
      new Set([refused.commandId])
    ).items;

    expect(item?.redone).toBe(true);
    expect(item?.actions).toEqual(["discard"]);
    expect(item?.detail).toContain("Você já refez esta venda");
    expect(discardWarning(item as AttentionItem)).toContain(
      "A venda refeita já está registrada ou guardada e não muda"
    );
  });

  it("offers no redo for a sale refused for another account code, nor for a product", async () => {
    const { outbox, product, refuse, sale } = await setup();
    const wrong = await sale();
    await refuse(wrong.commandId, "wrong_device");
    expect((await itemOf(outbox)).actions).toEqual([
      "sign_in_again",
      "discard",
    ]);
    await outbox.discard(wrong.commandId);

    const queued = await product("Camiseta", "CAM");
    await refuse(queued.commandId, "authorization_revoked");
    expect((await itemOf(outbox)).actions).toEqual([
      "sign_in_again",
      "discard",
    ]);
  });

  it("tells, before a discard of a sale refused for authorization, to redo it first", () => {
    const base: AttentionItem = {
      actions: ["redo_sale", "discard"],
      blocksQueue: true,
      cause: "authorization_revoked",
      code: "authorization_revoked",
      commandId: uuid(1),
      detail: "",
      kind: "sale",
      redone: false,
      title: "",
    };
    expect(discardWarning(base)).toContain("use Refazer esta venda antes");
    expect(
      discardWarning({
        ...base,
        actions: ["sign_in_again", "discard"],
        code: "wrong_device",
      })
    ).not.toContain("Refazer");
  });

  it("keeps the words about the access coming back for the other account codes, and sends them to sign in again", async () => {
    const { outbox, refuse, sale } = await setup();
    const wrong = await sale();
    await refuse(wrong.commandId, "wrong_device");
    const item = await itemOf(outbox);
    expect(item.detail).toContain("se o acesso não voltar");
    expect(item.detail).toContain("Sair e entrar de novo");
  });

  it("titles every refused sale with its value and moment, so two of them are told apart", async () => {
    const { outbox, refuse, sale } = await setup();
    const first = await sale();
    const second = await sale();
    await refuse(first.commandId, "sale_occurred_too_old");
    await outbox.markSending(second.commandId);
    await outbox.reject(second.commandId, "insufficient_stock");
    const [one, two] = buildAttention(await outbox.snapshot()).items;
    const expected = `Venda de R$ 20,00 · ${formatShortInstant(now.toISOString())}`;
    expect([one?.title, two?.title]).toEqual([expected, expected]);
    expect(expected).toMatch(SALE_TITLE);
  });

  it("falls back to the count of items when the sale cannot be priced", async () => {
    const { outbox, refuse, sale } = await setup();
    const refused = await sale();
    await refuse(refused.commandId, "insufficient_stock");
    const snapshot = await outbox.snapshot();
    const unpriced = {
      ...snapshot,
      commands: snapshot.commands.map((command) => ({
        ...command,
        payload: {
          ...(command.payload as object),
          items: [{ quantity: "x", unitPrice: "y" }],
        },
      })),
    };
    expect(buildAttention(unpriced).items[0]?.title).toBe(
      `Venda de 1 item · ${formatShortInstant(now.toISOString())}`
    );
  });

  it("says a refused non-sale as redo-it", async () => {
    const { outbox, product, refuse } = await setup();
    const queued = await product("Camiseta", "CAM");
    await refuse(queued.commandId, "authorization_revoked");
    const item = await itemOf(outbox);
    expect(item.detail).toBe(
      "O Polaris recusou este registro: a permissão deste aparelho mudou depois que ele foi feito (por exemplo, a loja foi encerrada e reaberta). Ele não é enviado sozinho. Se ainda valer, anote o que ele tinha, descarte este e faça o registro de novo. Se o seu acesso mudou, use Sair e entrar de novo."
    );
  });

  it("says what a discard loses, per kind", () => {
    const base = {
      actions: ["discard"],
      blocksQueue: true,
      cause: "other",
      code: "x",
      commandId: uuid(1),
      detail: "",
      redone: false,
      title: "",
    } as const;
    for (const kind of [
      "sale",
      "product",
      "customer",
      "customer_update",
      "stock",
    ] as const) {
      expect(discardWarning({ ...base, actions: ["discard"], kind })).toContain(
        "apagad"
      );
    }
  });
});

describe("a customer edit that the server refused", () => {
  it("says the customer changed elsewhere and offers only to discard, changing no local row", async () => {
    const { customerEdit, outbox, refuse, writer } = await setup();
    const edit = await customerEdit("Ana Lima");
    await refuse(edit.commandId, "customer_version_conflict");
    const item = await itemOf(outbox);

    expect(item).toMatchObject({
      actions: ["discard"],
      cause: "version_conflict",
      code: "customer_version_conflict",
      kind: "customer_update",
      title: "Alteração do cliente Ana Lima",
    });
    expect(item.detail).toContain("nada foi sobrescrito");
    expect(item.detail).not.toContain("saldo");
    expect(discardWarning(item)).toContain("cadastro continua");

    await discardAttentionItem(item, { outbox, writer });
    expect((await outbox.snapshot()).commands).toEqual([]);
  });

  it("says the customer no longer exists", async () => {
    const { customerEdit, outbox, refuse } = await setup();
    await refuse((await customerEdit("Ana")).commandId, "customer_not_found");
    const item = await itemOf(outbox);
    expect(item.cause).toBe("unavailable");
    expect(item.detail).toContain("não existe mais");
  });
});

describe("a sale refused for its payment profile", () => {
  it.each([
    ["payment_profile_changed", "profile_changed"],
    ["payment_profile_unavailable", "profile_unavailable"],
  ])(
    "%s offers resubmit without the profile and discard, never a plain resubmit",
    async (code, cause) => {
      const { lease, outbox, refuse, sale } = await setup();
      const refused = await sale();
      await refuse(refused.commandId, code);
      const item = await itemOf(outbox);

      expect(item.cause).toBe(cause);
      expect(item.actions).toEqual(["resubmit_without_profile", "discard"]);
      expect(item.detail).toContain("Reenviar sem forma de receber");

      await resubmitAttentionItem(item, { lease, outbox });
      const after = await outbox.snapshot();
      expect(after.commands).toHaveLength(1);
      expect(after.commands[0]?.commandId).not.toBe(refused.commandId);
      expect(after.commands[0]?.status).toBe("pending");
      expect(after.commands[0]?.payload).not.toHaveProperty("paymentProfile");
    }
  );

  it.each(["payment_profile_changed", "payment_profile_unavailable"])(
    "%s on a sale of one payment asks to register it again before discarding, without the redo",
    async (code) => {
      const { outbox, refuse, sale } = await setup();
      const refused = await sale();
      await refuse(refused.commandId, code);
      const item = await itemOf(outbox);

      expect(item.actions).toEqual(["resubmit_without_profile", "discard"]);
      const warning = discardWarning(item);
      expect(warning).toBe(
        "A venda será apagada deste aparelho e os itens não ficam guardados. Se ela aconteceu, registre a venda de novo antes de descartar."
      );
      expect(warning).not.toContain("Refazer");
    }
  );
});

describe("a sale paid in parts refused for the profile of a part", () => {
  const card = { expectedVersion: 2, id: uuid(801) };
  const pix = { expectedVersion: 5, id: uuid(802) };

  async function splitSale(
    first: { expectedVersion: number; id: string } | null,
    second: { expectedVersion: number; id: string } | null,
    code = "payment_profile_changed"
  ) {
    const context = await setup();
    const { command } = await createOfflineSale({
      deviceId,
      lease: context.lease,
      lines: [{ quantity: 2, variantId }],
      newCommandId: context.id,
      now: () => now,
      organizationId,
      outbox: context.outbox,
      payments: [
        { amount: "5.00", method: "pix", paymentProfile: first },
        {
          amount: "15.00",
          installmentPlan: "merchant",
          installments: 2,
          method: "credit_card",
          paymentProfile: second,
        },
      ],
      reader: context.writer,
    });
    await context.refuse(command.commandId, code);
    return { ...context, command };
  }

  it("with the profile only on part 2, offers redo, resubmit without it and discard, and names the part", async () => {
    const { outbox } = await splitSale(null, card);
    const item = await itemOf(outbox);
    expect(item.actions).toEqual([
      "redo_sale",
      "resubmit_without_profile",
      "discard",
    ]);
    expect(item.detail).toContain("A forma de receber da parte 2");
    expect(item.detail).toContain("a venda inteira foi recusada");
    expect(item.detail).toContain("Refazer esta venda");
    expect(item.detail).toContain(
      "ficam desconhecidos, e a outra parte não muda."
    );
  });

  it("refused as invalid_payload, offers redo and discard with the parts kept", async () => {
    const { command, outbox } = await splitSale(null, null, "invalid_payload");
    const item = await itemOf(outbox);
    expect(item.cause).toBe("other");
    expect(item.actions).toEqual(["redo_sale", "discard"]);
    expect(item.detail).toBe(
      "O Polaris recusou esta venda dividida porque algum dado dela não foi aceito; nada foi registrado e as duas partes estão guardadas aqui. Toque em Refazer esta venda: as duas partes voltam a Vender. Confira os valores de cada parte e, depois de confirmar a nova, descarte esta."
    );
    const [kept] = (await outbox.snapshot()).commands;
    expect(kept?.payload).toEqual(command.payload);
  });

  it("tells, before a discard of a split sale refused as invalid_payload and not redone, to redo it first", async () => {
    const { outbox } = await splitSale(null, null, "invalid_payload");
    expect(discardWarning(await itemOf(outbox))).toContain(
      "use Refazer esta venda antes"
    );
  });

  it("tells, before a discard of a split sale refused for its profile and not redone, to redo it first", async () => {
    const { outbox } = await splitSale(null, card);
    expect(discardWarning(await itemOf(outbox))).toContain(
      "use Refazer esta venda antes"
    );
  });

  it("tells, before a discard of a split sale with two different profiles and not redone, to redo it first", async () => {
    const { outbox } = await splitSale(card, pix);
    const item = await itemOf(outbox);
    expect(item.actions).toEqual(["redo_sale", "discard"]);
    expect(discardWarning(item)).toContain("use Refazer esta venda antes");
  });

  it("keeps the redone text for a split sale already redone", async () => {
    const { command, outbox } = await splitSale(null, card);
    const [item] = buildAttention(
      await outbox.snapshot(),
      new Set([command.commandId])
    ).items;
    expect(item?.actions).toEqual(["discard"]);
    const warning = discardWarning(item as AttentionItem);
    expect(warning).toContain("A venda refeita já está registrada ou guardada");
    expect(warning).not.toContain("Refazer");
  });

  it("a split sale refused for another unknown code keeps only discard", async () => {
    const { outbox } = await splitSale(null, null, "something_else");
    const item = await itemOf(outbox);
    expect(item.actions).toEqual(["discard"]);
    expect(discardWarning(item)).not.toContain("Refazer");
  });

  it("refused as invalid_payload and already redone, offers only discard", async () => {
    const { command, outbox } = await splitSale(null, null, "invalid_payload");
    const [item] = buildAttention(
      await outbox.snapshot(),
      new Set([command.commandId])
    ).items;
    expect(item?.actions).toEqual(["discard"]);
    expect(item?.detail).toContain("Você já refez esta venda");
  });

  it("resubmitting without the profile keeps the parts and their order and takes it only from the part that had it", async () => {
    const { command, lease, outbox } = await splitSale(null, card);
    await resubmitAttentionItem(await itemOf(outbox), { lease, outbox });
    const [next] = (await outbox.snapshot()).commands;
    expect(next?.commandId).not.toBe(command.commandId);
    expect(next?.status).toBe("pending");
    const sent = next?.payload as {
      payments: { amount: string; method: string; paymentProfile: unknown }[];
    };
    expect(next?.payload).not.toHaveProperty("payment");
    expect(next?.payload).not.toHaveProperty("paymentProfile");
    expect(
      sent.payments.map(({ amount, method, paymentProfile }) => ({
        amount,
        method,
        paymentProfile,
      }))
    ).toEqual([
      { amount: "5.00", method: "pix", paymentProfile: null },
      { amount: "15.00", method: "credit_card", paymentProfile: null },
    ]);
  });

  it("with the same profile on both parts, takes it from both and says so", async () => {
    const { lease, outbox } = await splitSale(card, card);
    const item = await itemOf(outbox);
    expect(item.detail).toContain("das duas partes");
    expect(item.detail).toContain("ficam desconhecidos.");
    expect(item.detail).not.toContain("a outra parte");
    await resubmitAttentionItem(item, { lease, outbox });
    const sent = (await outbox.snapshot()).commands[0]?.payload as {
      payments: { paymentProfile: unknown }[];
    };
    expect(sent.payments.map((part) => part.paymentProfile)).toEqual([
      null,
      null,
    ]);
  });

  it("with two different profiles, does not guess the part: only redo and discard, and the resubmit is refused with the sale kept", async () => {
    const { command, lease, outbox } = await splitSale(pix, card);
    const item = await itemOf(outbox);
    expect(item.actions).toEqual(["redo_sale", "discard"]);
    expect(item.detail).toContain("de uma das partes");
    expect(item.detail).not.toContain("Reenviar sem forma de receber");
    await expect(
      resubmitRejectedSale(outbox, {
        commandId: command.commandId,
        lease,
        withoutProfile: true,
      })
    ).rejects.toThrow("split_sale_profile_unknown");
    const [kept] = (await outbox.snapshot()).commands;
    expect(kept?.commandId).toBe(command.commandId);
    expect(kept?.payload).toEqual(command.payload);
  });

  it("an archived profile reads as archived, with the same ways out", async () => {
    const { outbox } = await splitSale(
      null,
      card,
      "payment_profile_unavailable"
    );
    const item = await itemOf(outbox);
    expect(item.cause).toBe("profile_unavailable");
    expect(item.detail).toContain("foi arquivada ou removida");
    expect(item.actions).toContain("redo_sale");
  });

  it("a payload of one part is a sale paid in one go: no redo, no parts in the title", async () => {
    const context = await setup();
    const { command } = await createOfflineSale({
      deviceId,
      lease: context.lease,
      lines: [{ quantity: 2, variantId }],
      newCommandId: context.id,
      now: () => now,
      organizationId,
      outbox: context.outbox,
      payments: [{ amount: "20.00", method: "pix", paymentProfile: card }],
      reader: context.writer,
    });
    await context.refuse(command.commandId, "payment_profile_changed");
    const item = await itemOf(context.outbox);
    expect(item.actions).toEqual(["resubmit_without_profile", "discard"]);
    expect(item.title).toMatch(SALE_TITLE);
  });

  it("once redone, only discard is left", async () => {
    const { command, outbox } = await splitSale(pix, card);
    const [item] = buildAttention(
      await outbox.snapshot(),
      new Set([command.commandId])
    ).items;
    expect(item?.actions).toEqual(["discard"]);
    expect(item?.redone).toBe(true);
    expect(item?.detail).toContain("Você já refez esta venda");
  });
});

describe("the title of a refused sale paid in parts", () => {
  it("names the parts between the value and the moment; a sale of one payment keeps its title", async () => {
    const context = await setup();
    const single = await context.sale();
    const { command } = await createOfflineSale({
      deviceId,
      lease: context.lease,
      lines: [{ quantity: 2, variantId }],
      newCommandId: context.id,
      now: () => now,
      organizationId,
      outbox: context.outbox,
      payments: [
        { amount: "5.00", method: "pix", paymentProfile: null },
        { amount: "15.00", method: "debit_card", paymentProfile: null },
      ],
      reader: context.writer,
    });
    await context.refuse(single.commandId, "insufficient_stock");
    await context.refuse(command.commandId, "insufficient_stock");
    const titles = buildAttention(await context.outbox.snapshot()).items.map(
      (item) => item.title
    );
    expect(titles[0]).toMatch(SALE_TITLE);
    expect(titles[1]).toBe(
      `Venda de R$ 20,00 · Pix + Débito · ${formatShortInstant(now.toISOString())}`
    );
  });
});

describe("the names of the parts in Pendências", () => {
  it("are the short names of the sale screen, method by method", () => {
    expect([...PART_METHOD_LABELS]).toEqual(
      SALE_METHOD_CARDS.map(([method, label]) => [method, label])
    );
  });
});
