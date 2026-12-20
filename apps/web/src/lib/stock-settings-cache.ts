import {
  type StockSettingsReadModel,
  stockSettingsReadModelSchema,
} from "@polaris/contracts";
import type { PreferenceStorage } from "./current-organization-model";
import { type ListableStorage, storedKeys } from "./stored-keys";

/**
 * The stock alert limit of an organization as of the last time Configurações read or saved it with a connection, kept
 * so the screens that mark a variant as low can read it without one. It is a convenience for drawing the screen, never
 * proof of anything: the server holds the limit. The copy goes away with the session (sign-out, an "unauthorized"
 * answer, a closed store), like the cached payment profiles.
 */
const KEY_PREFIX = "polaris.offline.stockSettings.";

const keyOf = (organizationId: string) => `${KEY_PREFIX}${organizationId}`;

export function writeStockSettingsCache(
  storage: PreferenceStorage | null,
  organizationId: string,
  settings: StockSettingsReadModel
): void {
  try {
    storage?.setItem(
      keyOf(organizationId),
      JSON.stringify({ lowStockThreshold: settings.lowStockThreshold })
    );
  } catch {
    // Without it the screens that read the limit offline only lose the warning.
  }
}

function forgetCache(
  storage: PreferenceStorage | null,
  organizationId: string
): void {
  try {
    storage?.removeItem(keyOf(organizationId));
  } catch {
    // a blocked storage keeps it, and it is ignored again at the next read
  }
}

/** The cached limit, or null when missing, corrupt or not the contract's shape; a copy that is not valid is dropped from the storage. */
export function readStockSettingsCache(
  storage: PreferenceStorage | null,
  organizationId: string
): StockSettingsReadModel | null {
  let text: string | null | undefined;
  try {
    text = storage?.getItem(keyOf(organizationId));
  } catch {
    return null;
  }
  if (text === null || text === undefined) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    forgetCache(storage, organizationId);
    return null;
  }
  const checked = stockSettingsReadModelSchema.safeParse(parsed);
  if (!checked.success) {
    forgetCache(storage, organizationId);
    return null;
  }
  return checked.data;
}

/** Forgets the limit of every organization (the session ended). */
export function clearStockSettingsCaches(
  preference: ListableStorage | null
): void {
  try {
    for (const key of storedKeys(preference, (name) =>
      name.startsWith(KEY_PREFIX)
    )) {
      preference?.removeItem(key);
    }
  } catch {
    // Nothing to clean when storage is unavailable.
  }
}
