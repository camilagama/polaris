import type { PreferenceStorage } from "../lib/current-organization-model";
import {
  NO_PROFILE_CHOICE,
  NO_SALE_PRESET,
  SALE_METHOD_CARDS,
  type SaleFormState,
  type SaleMethod,
  type SalePreset,
} from "./sale-form-model";

/**
 * The method and the payment profile of the last sale this device recorded for the store, offered on the next sale
 * as the choice already made: at the counter they almost never change. Like the remembered prices, only
 * convenience: the server never reads them, a changed profile still asks to review the preview, and losing them
 * costs one more touch.
 */
export interface RememberedPayment {
  method: SaleMethod;
  /** Null is the sale made with "Sem perfil". */
  profile: { id: string; version: number } | null;
}

const KEY_PREFIX = "polaris.sale.lastPayment.v1:";
const METHODS = new Set<string>(SALE_METHOD_CARDS.map(([method]) => method));

export function lastPaymentKey(organizationId: string): string {
  return `${KEY_PREFIX}${organizationId}`;
}

function isProfile(value: unknown): value is { id: string; version: number } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const { id, version } = value as Record<string, unknown>;
  return (
    typeof id === "string" &&
    id !== "" &&
    id !== NO_PROFILE_CHOICE &&
    typeof version === "number" &&
    Number.isInteger(version) &&
    version >= 0
  );
}

function parseRemembered(text: string): RememberedPayment | null {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const { method, profile } = parsed as Record<string, unknown>;
  if (typeof method !== "string" || !METHODS.has(method)) {
    return null;
  }
  if (profile !== null && !isProfile(profile)) {
    return null;
  }
  return { method: method as SaleMethod, profile };
}

function forgetLastPayment(
  storage: PreferenceStorage | null,
  organizationId: string
): void {
  try {
    storage?.removeItem(lastPaymentKey(organizationId));
  } catch {
    // a blocked storage keeps it, and it is ignored again at the next read
  }
}

/**
 * Reads what was remembered. A value without a known method, or with a profile that is not an id and a version, is
 * not remembered and is dropped from the storage, so it is read once and never again; fields it has besides those
 * are ignored, so a value written by another build is not lost. It only ever picks the checked method: the method
 * cards of the sale never depend on it.
 */
export function readLastPayment(
  storage: PreferenceStorage | null,
  organizationId: string
): RememberedPayment | null {
  let text: string | null | undefined;
  try {
    text = storage?.getItem(lastPaymentKey(organizationId));
  } catch {
    return null;
  }
  if (text === null || text === undefined) {
    return null;
  }
  let remembered: RememberedPayment | null = null;
  try {
    remembered = text === "" ? null : parseRemembered(text);
  } catch {
    remembered = null;
  }
  if (remembered === null) {
    forgetLastPayment(storage, organizationId);
  }
  return remembered;
}

export function writeLastPayment(
  storage: PreferenceStorage | null,
  organizationId: string,
  payment: RememberedPayment
): void {
  try {
    storage?.setItem(lastPaymentKey(organizationId), JSON.stringify(payment));
  } catch {
    // a full or blocked storage only costs the convenience
  }
}

/**
 * What a sale the device just recorded leaves to remember, from the form it was sent with; null when the form had
 * no method or profile settled (it never reaches here, the evaluation refuses it first). A sale paid in two parts
 * leaves nothing: what is remembered is a single method and profile, and the next sale never opens split.
 */
export function paymentOfSentForm(
  form: SaleFormState
): RememberedPayment | null {
  if (form.split !== null) {
    return null;
  }
  const { method } = form.payment;
  const { choice, seenVersion } = form.profile;
  if (method === "" || choice === "") {
    return null;
  }
  if (choice === NO_PROFILE_CHOICE) {
    return { method, profile: null };
  }
  return seenVersion === null
    ? null
    : { method, profile: { id: choice, version: seenVersion } };
}

/**
 * The choices a new sale starts with: the last sale's method and profile, or "Sem perfil" in a store that has no
 * active profile (null count: not read yet). A remembered "Sem perfil" only holds while the store has no active
 * profile: once it has one, the profile is left blank for the person to choose and the remembered method stays (a
 * null count, profiles not read yet, keeps the method too: it is the same start the read will confirm). The remembered
 * profile keeps the version it was used with, so a profile that changed since asks for "Revisei a prévia
 * atualizada" again, and one that left the list is cleared with its notice.
 */
export function salePresetFrom(
  remembered: RememberedPayment | null,
  activeProfileCount: number | null
): SalePreset {
  if (remembered?.profile) {
    return {
      method: remembered.method,
      profileChoice: remembered.profile.id,
      profileVersion: remembered.profile.version,
    };
  }
  if (activeProfileCount !== 0) {
    return remembered
      ? { method: remembered.method, profileChoice: "", profileVersion: null }
      : NO_SALE_PRESET;
  }
  return {
    method: remembered?.method ?? "",
    profileChoice: NO_PROFILE_CHOICE,
    profileVersion: null,
  };
}
