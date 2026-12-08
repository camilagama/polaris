import type {
  LocalVariantReadModel,
  OfflineSalePayload,
} from "@polaris/contracts";
import {
  type ConfirmSaleItemInput,
  normalizeConfirmSaleCommand,
} from "@polaris/domain/sales/confirm-sale";
import {
  calculateSaleAdjustments,
  type SaleAdjustmentInput,
} from "@polaris/domain/sales/sale-adjustments";
import type { SalePaymentInput } from "@polaris/domain/sales/sale-payment";
import type { OutboxCommand } from "./outbox/command";
import type { Outbox } from "./outbox/outbox";
import { effectiveStock, type LocalInventoryReader } from "./stock-commands";

/**
 * A sale made without a connection (plan PR57). The device records what
 * happened (the lines, the prices it charged, the payment, when) as ONE
 * `sale.confirm` command and shows the sale as pending; the server confirms it
 * with the same transaction the online screen uses, taking the stock under its
 * own locks. Stock is server-authoritative: the device may warn that its copy of
 * the stock looks too low, but it never refuses a sale that really happened and
 * never decides that it fits.
 *
 * What the person sees, for each sale (`OfflineSaleState`):
 * - `pending`: waiting to be sent;
 * - `syncing`: being sent now;
 * - `confirmed`: the server accepted it (reported by `syncOutbox`, afterwards the
 *   sale is in the recent sales the next pull brings);
 * - `rejected`: the server refused it for a business reason (not enough stock, a
 *   product that is no longer sold, a date outside the window). It stays visible,
 *   blocks the queue and is resolved by `resubmitRejectedSale` (same sale, a new
 *   command, after the cause was fixed) or `discardPendingSale`;
 * - `needs_attention`: refused because of the account, not the sale (access
 *   revoked, lease, device, entitlement). Nothing about the sale is wrong; the
 *   person has to fix the account (PR58) first, so it cannot be resubmitted here.
 */
const SALE_CONFIRM = "sale.confirm";

type OfflineSaleState =
  | "confirmed"
  | "needs_attention"
  | "pending"
  | "rejected"
  | "syncing";

/** Refusals about the account or the device, not about the sale. */
const ACCOUNT_REFUSALS: ReadonlySet<string> = new Set([
  "authorization_revoked",
  "capability_not_in_lease",
  "entitlement_changed",
  "invalid_creation_time",
  "lease_invalid",
  "session_changed",
  "wrong_device",
]);

/**
 * Refusals about the payment profile the sale was priced with (it changed since
 * the device saw it, or was archived or removed). Nothing else about the sale is
 * wrong, so it can be sent again without the profile.
 */
const PROFILE_REFUSALS: ReadonlySet<string> = new Set([
  "payment_profile_changed",
  "payment_profile_unavailable",
]);

/** Reads the local copy of a variant (its list price). */
export interface LocalVariantReader {
  variantRow: (variantId: string) => Promise<LocalVariantReadModel | undefined>;
}

export class MissingSalePriceError extends Error {
  constructor() {
    super("missing_sale_price");
    this.name = "MissingSalePriceError";
  }
}

export class UnknownLocalVariantError extends Error {
  constructor() {
    super("unknown_local_variant");
    this.name = "UnknownLocalVariantError";
  }
}

interface OfflineSaleLine {
  /** BRL price actually charged; the variant's list price by default. */
  chargedUnitPrice?: string;
  /** BRL list price to record; the variant's list price by default. */
  listedUnitPrice?: string;
  quantity: number;
  variantId: string;
}

/** One part of a split payment, with the profile the device saw for it (or none). */
export interface OfflineSalePaymentPart extends SalePaymentInput {
  amount: string;
  paymentProfile: { expectedVersion: number; id: string } | null;
}

/**
 * Exactly one of `payment` or `payments` is present (checked when the sale is
 * built, as the contract does). The first pays the whole total one way, priced
 * with the sale-level `paymentProfile`; the second pays it in parts, each with
 * its own profile, and has no sale-level one.
 */
export interface CreateOfflineSaleRequest {
  adjustments?: readonly SaleAdjustmentInput[];
  deviceId: string;
  /** The signed lease token the device holds for this organization (PR49). */
  lease: string;
  lines: readonly OfflineSaleLine[];
  newCommandId?: () => string;
  now?: () => Date;
  organizationId: string;
  outbox: Outbox;
  payment?: SalePaymentInput | undefined;
  /**
   * The payment profile the sale was priced with, by id and by the version the
   * person saw. The server refuses the sale if that is no longer the current
   * version; null prices it with the plain payment method.
   */
  paymentProfile?: { expectedVersion: number; id: string } | null | undefined;
  payments?: readonly OfflineSalePaymentPart[] | undefined;
  reader: LocalInventoryReader & LocalVariantReader;
}

interface StockWarning {
  /** What the device's copy of the stock says is available. */
  available: number;
  requested: number;
  variantId: string;
}

export interface OfflineSaleResult {
  command: OutboxCommand;
  /** Total the customer owes, as the server will compute it. */
  totalDue: string;
  /** Lines the local stock does not seem to cover; the sale is queued anyway. */
  warnings: StockWarning[];
}

async function itemsFor(
  request: CreateOfflineSaleRequest
): Promise<ConfirmSaleItemInput[]> {
  const items: ConfirmSaleItemInput[] = [];
  for (const line of request.lines) {
    // biome-ignore lint/performance/noAwaitInLoops: lines are read in order
    const variant = await request.reader.variantRow(line.variantId);
    if (!variant) {
      throw new UnknownLocalVariantError();
    }
    const listed =
      line.listedUnitPrice ?? variant.listPrice ?? line.chargedUnitPrice;
    const charged = line.chargedUnitPrice ?? variant.listPrice;
    if (!(listed && charged)) {
      throw new MissingSalePriceError();
    }
    items.push({
      chargedUnitPrice: charged,
      listedUnitPrice: listed,
      quantity: line.quantity,
      variantId: line.variantId,
    });
  }
  return items;
}

async function stockWarnings(
  request: CreateOfflineSaleRequest,
  items: readonly ConfirmSaleItemInput[]
): Promise<StockWarning[]> {
  const requested = new Map<string, number>();
  for (const item of items) {
    requested.set(
      item.variantId,
      (requested.get(item.variantId) ?? 0) + item.quantity
    );
  }
  const warnings: StockWarning[] = [];
  for (const [variantId, quantity] of requested) {
    // biome-ignore lint/performance/noAwaitInLoops: variants are checked in order
    const stock = await effectiveStock(
      request.outbox,
      request.reader,
      variantId
    );
    if (quantity > stock.quantity) {
      warnings.push({
        available: stock.quantity,
        requested: quantity,
        variantId,
      });
    }
  }
  return warnings;
}

/**
 * What the device stores: the contract's payload, with the sale-level profile
 * present only when there is one, and exactly one of `payment` or `payments`.
 */
type StoredSalePayload = Omit<
  OfflineSalePayload,
  "payment" | "paymentProfile"
> & {
  payment?: NonNullable<OfflineSalePayload["payment"]>;
  paymentProfile?: { expectedVersion: number; id: string };
};

/** Rejects a request that names both forms of payment or neither, before anything is queued. */
export class InvalidOfflinePaymentFormError extends Error {
  constructor() {
    super("invalid_offline_payment_form");
    this.name = "InvalidOfflinePaymentFormError";
  }
}

const storedPayment = (payment: SalePaymentInput) => ({
  anticipationRequested: payment.anticipationRequested ?? false,
  installmentPlan: payment.installmentPlan ?? null,
  installments: payment.installments ?? null,
  method: payment.method,
});

/**
 * The payment part of the payload. A single payment keeps the shape a device
 * has always queued (a profile absent, not null, when there is none), so the
 * servers already deployed read it as before; a split carries its parts in the
 * order the person entered them, which is the order the server records and the
 * payload hash covers.
 */
function paymentFields(
  request: CreateOfflineSaleRequest
): Pick<StoredSalePayload, "payment" | "paymentProfile" | "payments"> {
  const hasPayment = request.payment !== undefined;
  const hasParts = request.payments !== undefined;
  if (hasPayment === hasParts || (hasParts && request.paymentProfile)) {
    throw new InvalidOfflinePaymentFormError();
  }
  if (request.payments !== undefined) {
    return {
      payments: request.payments.map((part) => ({
        amount: part.amount,
        ...storedPayment(part),
        paymentProfile: part.paymentProfile && {
          expectedVersion: part.paymentProfile.expectedVersion,
          id: part.paymentProfile.id,
        },
      })),
    };
  }
  return {
    payment: storedPayment(request.payment as SalePaymentInput),
    ...(request.paymentProfile
      ? { paymentProfile: request.paymentProfile }
      : {}),
  };
}

export async function createOfflineSale(
  request: CreateOfflineSaleRequest
): Promise<OfflineSaleResult> {
  const now = (request.now ?? (() => new Date()))();
  const commandId = (request.newCommandId ?? crypto.randomUUID.bind(crypto))();
  const payment = paymentFields(request);
  const items = await itemsFor(request);
  const payload: StoredSalePayload = {
    adjustments: [
      ...(request.adjustments ?? []),
    ] as OfflineSalePayload["adjustments"],
    items,
    occurredAt: now.toISOString(),
    ...payment,
    recordedAt: now.toISOString(),
  };
  // The same normalization the server runs, on this device's clock, so a sale
  // the server would refuse for its shape or amounts (parts that do not add up
  // to the total included) never enters the queue.
  const normalized = normalizeConfirmSaleCommand(
    {
      ...payload,
      commandId,
      commandVersion: 1,
      ...(payment.payments === undefined
        ? { paymentProfile: request.paymentProfile ?? null }
        : {}),
    },
    now
  );
  const warnings = await stockWarnings(request, items);
  const command = await request.outbox.enqueue({
    baseVersion: null,
    commandId,
    deviceId: request.deviceId,
    lease: request.lease,
    organizationId: request.organizationId,
    payload,
    type: SALE_CONFIRM,
  });
  return {
    command,
    totalDue: normalized.calculation.totalDue,
    warnings,
  };
}

export interface PendingSale {
  code: string | null;
  commandId: string;
  /** Lines of the sale. */
  lineCount: number;
  occurredAt: string;
  /** The method of each part of a sale paid in parts, in order; null for a sale paid in one go. */
  partMethods?: string[] | null;
  state: Exclude<OfflineSaleState, "confirmed">;
  /** What the customer owes, as the server computes it from the same lines and adjustments; null if it cannot be computed. */
  totalDue: string | null;
  /** Sum of the quantities of the lines. */
  unitCount: number;
}

function isSalePayload(value: unknown): value is OfflineSalePayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const row = value as Record<string, unknown>;
  return Array.isArray(row.items) && typeof row.occurredAt === "string";
}

/** The methods of the parts, in order, when the sale the device kept is paid in parts; null otherwise. */
export function partMethodsOf(payload: unknown): string[] | null {
  const payments =
    typeof payload === "object" && payload !== null
      ? (payload as { payments?: unknown }).payments
      : undefined;
  if (!Array.isArray(payments) || payments.length < 2) {
    return null;
  }
  return payments.map((part) => {
    const method = (part as { method?: unknown } | null)?.method;
    return typeof method === "string" ? method : "";
  });
}

/** The units of a payload the device kept: a line whose quantity is not a whole number counts as zero, never as NaN. */
export function unitCountOf(
  items: readonly ({ quantity?: unknown } | null)[]
): number {
  let units = 0;
  for (const item of items) {
    const quantity = item?.quantity;
    if (typeof quantity === "number" && Number.isInteger(quantity)) {
      units += quantity;
    }
  }
  return units;
}

export function offlineSaleTotalDue(
  payload: OfflineSalePayload
): string | null {
  try {
    return calculateSaleAdjustments({
      adjustments: payload.adjustments,
      items: payload.items,
    }).totalDue;
  } catch {
    // a payload the device kept but cannot price is shown without a value, never as zero
    return null;
  }
}

/** The value and the moment of a sale the device holds, for the panel of refusals; null if the command is not a readable sale. */
export function refusedSaleFacts(
  command: OutboxCommand
): { occurredAt: string; totalDue: string | null } | null {
  if (command.type !== SALE_CONFIRM || !isSalePayload(command.payload)) {
    return null;
  }
  return {
    occurredAt: command.payload.occurredAt,
    totalDue: offlineSaleTotalDue(command.payload),
  };
}

function stateOf(command: OutboxCommand): PendingSale["state"] {
  if (command.status === "pending") {
    return "pending";
  }
  if (command.status === "sending") {
    return "syncing";
  }
  return ACCOUNT_REFUSALS.has(command.rejection?.code ?? "")
    ? "needs_attention"
    : "rejected";
}

/** The sales still in the outbox, with the state the interface shows. */
export async function pendingSales(outbox: Outbox): Promise<PendingSale[]> {
  const { commands } = await outbox.snapshot();
  return commands.flatMap((command) =>
    command.type === SALE_CONFIRM && isSalePayload(command.payload)
      ? [
          {
            code: command.rejection?.code ?? null,
            commandId: command.commandId,
            lineCount: command.payload.items.length,
            occurredAt: command.payload.occurredAt,
            partMethods: partMethodsOf(command.payload),
            state: stateOf(command),
            totalDue: offlineSaleTotalDue(command.payload),
            unitCount: unitCountOf(command.payload.items),
          },
        ]
      : []
  );
}

/** The sales the server accepted in a sync run (`confirmed`), with their result. */
export function confirmedSales(
  accepted: readonly { commandId: string; result: unknown; type: string }[]
): { commandId: string; saleId: string | null; totalDue: string | null }[] {
  return accepted
    .filter((command) => command.type === SALE_CONFIRM)
    .map((command) => {
      const { saleId, totalDue } = (command.result ?? {}) as {
        saleId?: unknown;
        totalDue?: unknown;
      };
      return {
        commandId: command.commandId,
        saleId: typeof saleId === "string" ? saleId : null,
        totalDue: typeof totalDue === "string" ? totalDue : null,
      };
    });
}

async function findSale(
  outbox: Outbox,
  commandId: string
): Promise<OutboxCommand & { payload: OfflineSalePayload }> {
  const { commands } = await outbox.snapshot();
  const found = commands.find((command) => command.commandId === commandId);
  if (!(found && found.type === SALE_CONFIRM && isSalePayload(found.payload))) {
    throw new Error("not_a_pending_sale");
  }
  return found as OutboxCommand & { payload: OfflineSalePayload };
}

/**
 * The profile a refusal of a sale paid in parts is about, when the device can tell without the part: the sync keeps
 * only the code, so it is known only when every part with a profile uses the same one. With two different profiles,
 * or none, it is null and nothing is guessed: the way out is to redo the sale, which reprices every part with the
 * current profiles.
 */
export function refusedProfileOfParts(
  payments: readonly { paymentProfile: { id: string } | null }[]
): string | null {
  const ids = new Set(
    payments.flatMap((part) =>
      part.paymentProfile ? [part.paymentProfile.id] : []
    )
  );
  return ids.size === 1 ? ([...ids][0] ?? null) : null;
}

/**
 * The sale without the profile that was refused: a single payment loses the sale-level one; a sale in parts keeps its
 * parts and their order, and only the parts priced with the refused profile lose it, so their fees and term become
 * unknown (never zero) and the other part keeps its own.
 */
function withoutRefusedProfile<P extends OfflineSalePayload>(payload: P): P {
  if (payload.payments === undefined) {
    const { paymentProfile: _profile, ...rest } = payload;
    return rest as P;
  }
  const refused = Array.isArray(payload.payments)
    ? refusedProfileOfParts(payload.payments)
    : null;
  if (refused === null) {
    throw new Error("split_sale_profile_unknown");
  }
  return {
    ...payload,
    payments: payload.payments.map((part) =>
      part.paymentProfile?.id === refused
        ? { ...part, paymentProfile: null }
        : part
    ),
  };
}

/**
 * Sends the same sale again as a NEW command, after what made the server refuse
 * it was fixed (the missing stock was received, the product restored). The old
 * command is gone only once the new one is queued, so a crash in between leaves
 * a refused command to discard, never a lost sale. The sale keeps its commercial
 * time and its `recordedAt` evidence; only the command ID and the lease change.
 * A refusal about the account is not resubmittable from here.
 */
export async function resubmitRejectedSale(
  outbox: Outbox,
  request: {
    commandId: string;
    lease: string;
    newCommandId?: () => string;
    /**
     * Send it again without its payment profile (taxes and term unknown), the way
     * out of a profile that changed or went away. Only for those refusals; a sale
     * in parts loses only the refused profile (`refusedProfileOfParts`).
     */
    withoutProfile?: boolean;
  }
): Promise<OutboxCommand> {
  const sale = await findSale(outbox, request.commandId);
  if (sale.status !== "rejected") {
    throw new Error("sale_not_rejected");
  }
  if (ACCOUNT_REFUSALS.has(sale.rejection?.code ?? "")) {
    throw new Error("sale_needs_attention");
  }
  let { payload } = sale;
  if (request.withoutProfile) {
    if (!PROFILE_REFUSALS.has(sale.rejection?.code ?? "")) {
      throw new Error("sale_not_profile_refused");
    }
    payload = withoutRefusedProfile(sale.payload);
  }
  const next = await outbox.enqueue({
    baseVersion: null,
    commandId: (request.newCommandId ?? crypto.randomUUID.bind(crypto))(),
    deviceId: sale.deviceId,
    lease: request.lease,
    organizationId: sale.organizationId,
    payload,
    type: SALE_CONFIRM,
  });
  await outbox.discard(sale.commandId);
  return next;
}

/**
 * The explicit "this sale did not happen" action. A sale being sent is kept: the
 * server may already have confirmed it, so its answer decides.
 */
export async function discardPendingSale(
  outbox: Outbox,
  commandId: string
): Promise<void> {
  const sale = await findSale(outbox, commandId);
  if (sale.status === "sending") {
    throw new Error("sale_is_sending");
  }
  await outbox.discard(commandId);
}
