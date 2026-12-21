import { eq } from "drizzle-orm";
import { organizations } from "./schema/organization";
import { recordTenantAuditEvent } from "./tenant-audit";
import {
  TenantAuthorizationError,
  type TenantRequestIdentity,
  type TenantRequestTransaction,
} from "./tenant-transaction";

export const LOW_STOCK_THRESHOLD_MIN = 1;
export const LOW_STOCK_THRESHOLD_MAX = 9999;

export interface StockSettings {
  /** `null` is the warning turned off. */
  lowStockThreshold: number | null;
}

export interface SaveStockSettingsInput extends StockSettings {
  requestId?: string | null;
}

export class InvalidStockSettingsError extends Error {
  readonly code = "invalid_stock_settings";

  constructor() {
    super("invalid_stock_settings");
    this.name = "InvalidStockSettingsError";
  }
}

function isValidThreshold(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === "number" &&
      Number.isInteger(value) &&
      value >= LOW_STOCK_THRESHOLD_MIN &&
      value <= LOW_STOCK_THRESHOLD_MAX)
  );
}

/** The store's own setting: the filter is the identity's organization, set by the server, never the client's. */
export async function readStockSettings(
  transaction: TenantRequestTransaction,
  identity: TenantRequestIdentity
): Promise<StockSettings> {
  const [row] = await transaction
    .select({ lowStockThreshold: organizations.lowStockThreshold })
    .from(organizations)
    .where(eq(organizations.id, identity.organizationId));
  if (!row) {
    throw new TenantAuthorizationError("tenant_access_denied");
  }
  return { lowStockThreshold: row.lowStockThreshold };
}

/**
 * The row stays locked until the commit, so "nothing changed" is judged against what no other save can change. NO KEY
 * UPDATE serializes saves the same way but, unlike UPDATE, does not conflict with the KEY SHARE that every insert with a
 * foreign key to the store takes, so a sale or movement of the same store does not wait for the save.
 */
async function readStockSettingsForUpdate(
  transaction: TenantRequestTransaction,
  identity: TenantRequestIdentity
): Promise<StockSettings> {
  const [row] = await transaction
    .select({ lowStockThreshold: organizations.lowStockThreshold })
    .from(organizations)
    .where(eq(organizations.id, identity.organizationId))
    .for("no key update");
  if (!row) {
    throw new TenantAuthorizationError("tenant_access_denied");
  }
  return { lowStockThreshold: row.lowStockThreshold };
}

/**
 * The last write wins (a number with no version). Saving what is already stored changes nothing and leaves no audit
 * event; a change records one with no detail: the value is not personal data, but the record only says who and when.
 */
export async function saveStockSettings(
  transaction: TenantRequestTransaction,
  identity: TenantRequestIdentity,
  input: SaveStockSettingsInput
): Promise<StockSettings & { changed: boolean }> {
  if (!isValidThreshold(input.lowStockThreshold)) {
    throw new InvalidStockSettingsError();
  }
  const current = await readStockSettingsForUpdate(transaction, identity);
  if (current.lowStockThreshold === input.lowStockThreshold) {
    return { ...current, changed: false };
  }
  const [updated] = await transaction
    .update(organizations)
    .set({ lowStockThreshold: input.lowStockThreshold })
    .where(eq(organizations.id, identity.organizationId))
    .returning({ lowStockThreshold: organizations.lowStockThreshold });
  if (!updated) {
    throw new TenantAuthorizationError("tenant_access_denied");
  }
  await recordTenantAuditEvent(transaction, identity, {
    entityId: identity.organizationId,
    entityType: "organization",
    eventType: "stock_alert.threshold_changed",
    requestId: input.requestId ?? null,
  });
  return { lowStockThreshold: updated.lowStockThreshold, changed: true };
}
