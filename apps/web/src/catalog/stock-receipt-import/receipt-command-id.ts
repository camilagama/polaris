import { sha256Hex } from "../../lib/canonical-json";
import { hexOf } from "../../lib/hex";

const DOMAIN = "polaris/stock-receipt-import/v1";
const UUID_HEX_LENGTH = 32;
const VERSION_8 = "8";
// the variant of RFC 9562 is the bits 10 followed by two free bits: the digit is 8, 9, a or b
const VARIANT_VALUES = 4;
const VARIANT_MARK = 8;

export interface ReceiptCommandIdInput {
  /** `receiptFileHash` of the bytes of the file. */
  fileHash: string;
  organizationId: string;
  quantity: number;
  rowNumber: number;
  /** The day of the store (`YYYY-MM-DD`) on which the file is sent. */
  storeToday: string;
  unitCost: string;
  variantId: string;
}

/** Hex SHA-256 of the bytes of the file, so the same file is the same input whatever its name. */
export async function receiptFileHash(bytes: Uint8Array): Promise<string> {
  return hexOf(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)))
  );
}

/**
 * The command id of one row of a file of receipts: a UUIDv8 taken from the first 16 bytes of a SHA-256 of what
 * makes the entry (store, day of the store, file, row, variant, quantity and cost). The same file sent again on
 * the same day gives the same ids, so the server answers the second send as a replay and the stock is not added
 * twice; any of those inputs changing gives another id.
 */
export async function receiptCommandId(
  input: ReceiptCommandIdInput
): Promise<string> {
  const digest = await sha256Hex(
    [
      DOMAIN,
      input.organizationId,
      input.storeToday,
      input.fileHash,
      String(input.rowNumber),
      input.variantId,
      String(input.quantity),
      input.unitCost,
    ].join("|")
  );
  const hex = digest.slice(0, UUID_HEX_LENGTH);
  const variant = (
    (Number.parseInt(hex.charAt(16), 16) % VARIANT_VALUES) +
    VARIANT_MARK
  ).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `${VERSION_8}${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}
