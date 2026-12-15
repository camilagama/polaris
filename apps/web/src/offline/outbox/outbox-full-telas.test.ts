import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import {
  conflictMessage,
  customerErrorMessage,
} from "../../customers/customers-model";
import { productErrorMessage } from "../../catalog/product-errors";
import { queueOfflineStock } from "../../inventory/queue-offline-stock";
import {
  editStockField,
  prepareStockSubmission,
  reviewStock,
  startStockCommand,
  stockQueueFailed,
} from "../../inventory/stock-command-model";
import { stockTarget } from "../../inventory/stock-target";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { confirmOnDevice } from "../../sales/confirm-outcome";
import type {
  PreparedConfirmation,
  SaleAttempt,
} from "../../sales/sale-form-model";
import { createOfflineCustomer } from "../customer-create";
import { createOfflineProduct } from "../product-create";
import type { RuntimeContext } from "../runtime/offline-runtime";
import { InsufficientLocalStockError } from "../stock-commands";
import { FakeWriter } from "../test-support";
import { OUTBOX_MAX_PENDING, type OutboxCommand } from "./command";
import { MemoryOutboxStorage } from "./memory-storage";
import { Outbox, OutboxFullError } from "./outbox";
import { isOutboxFull, OUTBOX_FULL_TEXT } from "./outbox-full";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const productId = "0199c2d0-0000-7000-8000-0000000000f1";
const variantId = "0199c2d0-0000-7000-8000-0000000000b1";
const now = new Date("2026-10-14T12:30:00.000Z");
const today = "2026-10-14";
const HOUR = 3_600_000;
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function setup() {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: [
        "sale:create",
        "inventory:adjust",
        "customer:update",
        "product:create",
      ],
      deviceId,
      epoch: 0,
      expiresAt: new Date(now.getTime() + 24 * HOUR),
      grantId: uuid(900_000),
      issuedAt: new Date(now.getTime() - HOUR),
      organizationId,
      userId,
    }),
    key
  );
  const storage = new MemoryOutboxStorage();
  const outbox = new Outbox({
    deviceId,
    now: () => now,
    organizationId,
    storage,
    userId,
  });
  const writer = new FakeWriter();
  await writer.upsert("variants", [
    {
      id: variantId,
      isDefault: true,
      listPrice: "50.00",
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
      version: 3,
    },
  ]);
  const stores: RuntimeContext = {
    deviceId,
    lease,
    organizationId,
    outbox,
    writer,
  };
  return { lease, outbox, storage, stores, writer };
}

async function fillQueue(storage: MemoryOutboxStorage, lease: string) {
  await storage.transaction(async (tx) => {
    for (let n = 1; n <= OUTBOX_MAX_PENDING; n += 1) {
      const command: OutboxCommand = {
        attempts: 0,
        baseVersion: null,
        commandId: uuid(n),
        createdAt: now.toISOString(),
        deviceId,
        lastAttemptAt: null,
        lease,
        organizationId,
        payload: { n },
        rejection: null,
        seq: n,
        status: "pending",
        type: "sale.confirm",
      };
      // biome-ignore lint/performance/noAwaitInLoops: the in-memory put is synchronous staging
      await tx.put(command);
    }
  });
}

async function fullDevice() {
  const device = await setup();
  await fillQueue(device.storage, device.lease);
  return device;
}

async function queued(outbox: Outbox) {
  return (await outbox.snapshot()).commands.length;
}

function rowCounts(writer: FakeWriter) {
  return Object.fromEntries(
    Object.entries(writer.data).map(([name, rows]) => [name, rows.size])
  );
}

async function failure(work: Promise<unknown>) {
  return await work.then(
    () => null,
    (error: unknown) => error
  );
}

function preparedSale(): Extract<PreparedConfirmation, { ok: true }> {
  const attempt: SaleAttempt = {
    commandId: uuid(50_001),
    occurredAt: now.toISOString(),
    recordedAt: now.toISOString(),
    signature: "sig",
  };
  return {
    attempt,
    ok: true,
    request: {
      adjustments: [],
      commandId: attempt.commandId,
      commandVersion: 1,
      items: [
        {
          chargedUnitPrice: "45.00",
          listedUnitPrice: "55.00",
          quantity: 2,
          variantId,
        },
      ],
      occurredAt: attempt.occurredAt,
      organizationId,
      payment: {
        anticipationRequested: false,
        installmentPlan: null,
        installments: null,
        method: "pix",
      },
      paymentProfile: null,
      recordedAt: attempt.recordedAt,
    },
  };
}

const labels = new Map([[variantId, "Camiseta — Azul / M"]]);

function receiveCall() {
  const target = stockTarget(
    {
      isDefaultVariant: false,
      listPrice: "50.00",
      movingAverageCost: null,
      productId,
      productName: "Camiseta",
      productStatus: "active" as const,
      quantity: 5,
      sku: null,
      updatedAt: now.toISOString(),
      values: [{ optionName: "color" as const, optionValueName: "Azul" }],
      variantId,
      version: 3,
    },
    { costUnavailable: true }
  );
  let state = startStockCommand("receive", target, today);
  state = editStockField(state, "quantity", "10");
  state = editStockField(state, "unitCost", "12,50");
  const prepared = prepareStockSubmission({
    createId: () => uuid(50_002),
    organizationId,
    state: reviewStock(state),
  });
  if (!prepared.ok) {
    throw new Error("not prepared");
  }
  return { call: prepared.call, state };
}

describe("a full device queue, as each screen reads it", () => {
  it("says the final text word for word, with the limit's thousands dot", () => {
    expect(OUTBOX_FULL_TEXT).toBe(
      "Este aparelho já tem 10.000 alterações esperando envio, o máximo. Elas seguem quando houver conexão; se houver recusadas em Pendências, resolva-as. Depois, tente novamente. Nada foi guardado."
    );
  });

  it("recognizes only the full-queue error", () => {
    expect(isOutboxFull(new OutboxFullError())).toBe(true);
    expect(isOutboxFull(new Error("outbox_full"))).toBe(false);
    expect(isOutboxFull("outbox_full")).toBe(false);
    expect(isOutboxFull(null)).toBe(false);
  });

  it("Nova venda: refuses with the full-queue text, keeps the attempt and stores nothing", async () => {
    const { outbox, stores, writer } = await fullDevice();
    const before = rowCounts(writer);
    const prepared = preparedSale();

    const outcome = await confirmOnDevice(prepared, stores, labels);

    expect(outcome.completed).toBe(false);
    expect(outcome.attempt).toBe(prepared.attempt);
    expect(outcome.prices).toBeNull();
    expect(outcome.submission).toMatchObject({
      failure: { message: OUTBOX_FULL_TEXT },
      phase: "failed",
    });
    expect(await queued(outbox)).toBe(OUTBOX_MAX_PENDING);
    expect(rowCounts(writer)).toEqual(before);
  });

  it("Estoque: the entry is refused with the full-queue error and the screen reads the full-queue text", async () => {
    const { outbox, stores } = await fullDevice();
    const { call, state } = receiveCall();

    const error = await failure(queueOfflineStock({ call, stores }));

    expect(isOutboxFull(error)).toBe(true);
    expect(await queued(outbox)).toBe(OUTBOX_MAX_PENDING);
    const failed = stockQueueFailed(state, error);
    expect(failed.step).toBe("editing");
    expect(failed.submission).toMatchObject({
      failure: { message: OUTBOX_FULL_TEXT },
      phase: "failed",
    });
    expect(failed.submission).toMatchObject({ failure: { field: null } });
  });

  it("Clientes: the registration is refused, no customer row is kept and both messages read the full-queue text", async () => {
    const { outbox, stores, writer } = await fullDevice();

    const error = await failure(
      createOfflineCustomer({
        deviceId,
        input: { name: "Ana Lima", phone: "11999990000" },
        lease: stores.lease,
        organizationId,
        outbox,
        writer,
      })
    );

    expect(isOutboxFull(error)).toBe(true);
    expect(writer.data.customers.size).toBe(0);
    expect(await queued(outbox)).toBe(OUTBOX_MAX_PENDING);
    expect(customerErrorMessage(error, "save")).toBe(OUTBOX_FULL_TEXT);
    expect(conflictMessage(error, "save", false)).toBe(OUTBOX_FULL_TEXT);
  });

  it("Produtos: the registration is refused, no product row is kept and the message reads the full-queue text", async () => {
    const { outbox, stores, writer } = await fullDevice();
    const before = rowCounts(writer);

    const error = await failure(
      createOfflineProduct({
        deviceId,
        input: { listPrice: "49.90", name: "Camiseta" },
        lease: stores.lease,
        organizationId,
        outbox,
        writer,
      })
    );

    expect(isOutboxFull(error)).toBe(true);
    expect(rowCounts(writer)).toEqual(before);
    expect(await queued(outbox)).toBe(OUTBOX_MAX_PENDING);
    expect(productErrorMessage(error, "create")).toBe(OUTBOX_FULL_TEXT);
  });

  it("keeps the other failures with today's text", async () => {
    const { stores } = await setup();

    const dated = preparedSale();
    dated.request.recordedAt = new Date(now.getTime() + HOUR).toISOString();
    const notCarriable = await confirmOnDevice(dated, stores, labels);
    const other = await confirmOnDevice(
      preparedSale(),
      {
        ...stores,
        outbox: {
          enqueue: () => Promise.reject(new Error("x")),
        } as unknown as Outbox,
      },
      labels
    );
    const text = (outcome: typeof other) => JSON.stringify(outcome.submission);
    expect(text(notCarriable)).toContain("só pode ser confirmada com conexão");
    expect(text(other)).toContain("Não foi possível guardar a venda");
    expect(text(other)).not.toContain(OUTBOX_FULL_TEXT);

    const { state } = receiveCall();
    const generic = stockQueueFailed(state, new Error("x"));
    expect(generic.submission).toMatchObject({
      failure: {
        message: expect.stringContaining("Não foi possível guardar neste"),
      },
    });
    const insufficient = stockQueueFailed(
      state,
      new InsufficientLocalStockError()
    );
    expect(insufficient.submission).toMatchObject({
      failure: {
        field: "quantity",
        message: expect.stringContaining("Estoque insuficiente"),
      },
    });
    const staleError = new Error("stale_local_count");
    staleError.name = "StaleLocalCountError";
    const stale = stockQueueFailed(state, staleError);
    expect(JSON.stringify(stale.submission)).toContain(
      "O saldo deste aparelho"
    );

    expect(
      customerErrorMessage(new Error("customer_has_pending_command"))
    ).toBe(
      "Este cliente já tem uma alteração ou um cadastro aguardando envio. Espere o envio ou resolva em Pendências."
    );
    expect(customerErrorMessage(new Error("x"), "save")).toBe(
      "Não foi possível salvar o cliente. Revise os campos e tente novamente."
    );
  });
});
