import {
  type OfflineSalePayload,
  offlineSalePayloadSchema,
} from "@polaris/contracts";
import { confirmSale } from "@polaris/db/sale-repository";
import { withCapability } from "@polaris/db/tenant-transaction";
import {
  InsufficientStockError,
  InventoryQuantityLimitError,
  InventoryVariantNotFoundError,
} from "@polaris/domain/inventory/inventory";
import { MoneyLimitError } from "@polaris/domain/money/money";
import {
  InvalidConfirmSaleCommandError,
  normalizeConfirmSaleCommand,
  SaleCommandConflictError,
  SaleOccurredInFutureError,
  SalePaymentSplitMismatchError,
  SaleProductUnavailableError,
} from "@polaris/domain/sales/confirm-sale";
import {
  InvalidPaymentProfileError,
  PaymentProfileLifecycleError,
  PaymentProfileNotFoundError,
  PaymentProfileVersionConflictError,
} from "@polaris/domain/sales/payment-profile";
import { InvalidSaleSnapshotError } from "@polaris/domain/sales/sale";
import {
  InvalidSaleAdjustmentError,
  SaleAdjustmentLimitError,
  SaleDiscountExceedsSubtotalError,
} from "@polaris/domain/sales/sale-adjustments";
import { SaleOccurredTooOldError } from "@polaris/domain/sales/sale-dates";
import { InvalidSalePaymentError } from "@polaris/domain/sales/sale-payment";
import { logSaleRefusedInsufficientStock } from "../../observability/sale-refusal-log";
import { InvalidSyncPayloadError, type SyncCommandHandler } from "../push";

/**
 * `sale.confirm` (plan PR57): a sale made without a connection, confirmed by the
 * same `confirmSale` the online screen uses. The sale already carries what makes
 * it safe to replay (the command ID, the commercial time and the device's
 * `recordedAt` as evidence), so this handler only translates the payload and
 * names the refusals.
 *
 * Stock is server-authoritative: the sale takes its stock under the ledger's
 * locks and is refused whole (`insufficient_stock`) if any line does not fit,
 * leaving no sale, no payment and no movement. A device never decides that a sale
 * fits; it only learns it after syncing.
 */
const SALE_CREATE = "sale:create";

const SALE_REFUSAL = {
  commandConflict: "sale_command_conflict",
  dateInFuture: "sale_occurred_in_future",
  insufficientStock: "insufficient_stock",
  invalidPayload: "invalid_payload",
  paymentProfileChanged: "payment_profile_changed",
  paymentProfileUnavailable: "payment_profile_unavailable",
  paymentSplitMismatch: "sale_payment_split_mismatch",
  productUnavailable: "sale_product_unavailable",
  tooOld: "sale_occurred_too_old",
  variantNotFound: "variant_not_found",
} as const;

const payloadErrors = [
  InvalidConfirmSaleCommandError,
  InvalidPaymentProfileError,
  InvalidSaleAdjustmentError,
  InvalidSalePaymentError,
  InvalidSaleSnapshotError,
  InventoryQuantityLimitError,
  MoneyLimitError,
  SaleAdjustmentLimitError,
  SaleDiscountExceedsSubtotalError,
];

const placeholderCommandId = "00000000-0000-7000-8000-000000000000";

function classify(error: unknown): string | null {
  if (error instanceof InsufficientStockError) {
    return SALE_REFUSAL.insufficientStock;
  }
  if (error instanceof SaleProductUnavailableError) {
    return SALE_REFUSAL.productUnavailable;
  }
  if (error instanceof InventoryVariantNotFoundError) {
    return SALE_REFUSAL.variantNotFound;
  }
  if (error instanceof SaleOccurredTooOldError) {
    return SALE_REFUSAL.tooOld;
  }
  if (error instanceof SaleOccurredInFutureError) {
    return SALE_REFUSAL.dateInFuture;
  }
  if (error instanceof SaleCommandConflictError) {
    return SALE_REFUSAL.commandConflict;
  }
  if (error instanceof SalePaymentSplitMismatchError) {
    return SALE_REFUSAL.paymentSplitMismatch;
  }
  if (error instanceof PaymentProfileVersionConflictError) {
    return SALE_REFUSAL.paymentProfileChanged;
  }
  if (
    error instanceof PaymentProfileLifecycleError ||
    error instanceof PaymentProfileNotFoundError
  ) {
    return SALE_REFUSAL.paymentProfileUnavailable;
  }
  return payloadErrors.some((type) => error instanceof type)
    ? SALE_REFUSAL.invalidPayload
    : null;
}

/**
 * The single-payment form keeps its sale-level profile (absent means none); a
 * split payment carries the profile inside each part and sends no sale-level
 * one. Every field sent is passed on, so the domain refuses both forms
 * together behind the contract.
 */
function paymentForm(
  input: OfflineSalePayload
): Pick<
  Parameters<typeof confirmSale>[2],
  "payment" | "paymentProfile" | "payments"
> {
  const { payment, paymentProfile, payments } = input;
  if (payments !== undefined) {
    return {
      payments,
      ...(payment === undefined ? {} : { payment }),
      ...(paymentProfile === undefined ? {} : { paymentProfile }),
    };
  }
  return payment === undefined
    ? { paymentProfile: paymentProfile ?? null }
    : { payment, paymentProfile: paymentProfile ?? null };
}

function parsePayload(payload: unknown): OfflineSalePayload {
  const parsed = offlineSalePayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new InvalidSyncPayloadError({ cause: parsed.error });
  }
  try {
    // The same normalization the repository runs: a sale it would refuse for its
    // shape or its amounts is refused here as an invalid payload.
    // The sale's own time stands in for "now", so it is never ahead of the clock
    // here and every other check still runs: a sale dated ahead of the server clock
    // is its own refusal at execution, `sale_occurred_in_future`.
    normalizeConfirmSaleCommand(
      {
        adjustments: parsed.data.adjustments,
        commandId: placeholderCommandId,
        commandVersion: 1,
        items: parsed.data.items,
        occurredAt: parsed.data.occurredAt,
        recordedAt: parsed.data.recordedAt,
        ...paymentForm(parsed.data),
      },
      new Date(parsed.data.occurredAt)
    );
  } catch (error) {
    // Parts that do not add up are a refusal of their own, stored with its code
    // when the command runs, so the device can tell it apart from a bad shape.
    if (error instanceof SalePaymentSplitMismatchError) {
      return parsed.data;
    }
    if (payloadErrors.some((type) => error instanceof type)) {
      // biome-ignore lint/style/useErrorCause: the cause is passed in the options object.
      throw new InvalidSyncPayloadError({ cause: error });
    }
    throw error;
  }
  return parsed.data;
}

export function createSaleConfirmHandler(
  dependencies: { confirmSale: typeof confirmSale } = { confirmSale }
): SyncCommandHandler {
  return {
    capability: SALE_CREATE,
    classify,
    async execute(transaction, identity, payload, context) {
      const input = payload as OfflineSalePayload;
      let result: Awaited<ReturnType<typeof confirmSale>>;
      try {
        result = await dependencies.confirmSale(
          transaction,
          withCapability(identity, SALE_CREATE),
          {
            adjustments: input.adjustments,
            commandId: context.commandId,
            commandVersion: 1,
            items: input.items,
            occurredAt: input.occurredAt,
            ...paymentForm(input),
            recordedAt: input.recordedAt,
            requestId: context.commandId,
          }
        );
      } catch (error) {
        if (error instanceof InsufficientStockError) {
          logSaleRefusedInsufficientStock({
            organizationId: identity.organizationId,
            origin: "sync",
            requestId: context.requestId,
          });
        }
        throw error;
      }
      return {
        confirmedAt: result.sale.confirmedAt.toISOString(),
        saleId: result.sale.id,
        totalDue: result.totals.totalDue,
      };
    },
    parse: parsePayload,
    type: "sale.confirm",
  };
}
