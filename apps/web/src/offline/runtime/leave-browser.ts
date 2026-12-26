import { clearFirstSteps } from "../../app-shell/first-steps";
import { forgetLargeCatalog } from "../../home/home-inventory";
import {
  browserStorage,
  clearOrganizationsCache,
} from "../../lib/current-organization-model";
import { clearListReturns } from "../../lib/list-return-storage";
import { clearOrganizationsClosedHere } from "../../lib/organization-closed";
import { clearPaymentProfileCaches } from "../../lib/payment-profile-cache";
import { clearPeriodSummaryCaches } from "../../lib/period-summary-cache";
import { clearStockSettingsCaches } from "../../lib/stock-settings-cache";
import { forgetSessionLookups } from "../../lib/session-lookup";
import { notifyPlanUsageChanged } from "../../lib/plan-usage-changes";
import { writeSessionMarker } from "../../lib/session-marker";
import { clearClosedStores } from "../../organization/closed-stores-memory";
import { markSigningOut } from "../../lib/sign-out";
import { clearHistoryReturn } from "../../sales/history-return";
import {
  clearSaleAttempts,
  sessionStorageOrNull,
} from "../../sales/sale-attempt-storage";
import { clearSaleDrafts } from "../../sales/sale-draft-storage";
import { clearPlanNotice } from "../../subscription/plan-notice";
import type { SignInPath } from "../../lib/sign-in-path";

/**
 * The session is over: the next person to open this browser must not be offered
 * these organizations. The queue is not touched (it belongs to the user's own
 * namespace and stays for their next session).
 */
export function forgetSessionCaches(): void {
  markSigningOut();
  clearSessionCaches();
}

/**
 * Drops the copies a session left in the browser without marking the page as leaving: a refusal of one
 * call does not say the person will not come back, and a screen that is signed in again (in another tab)
 * has to be able to keep its copies anew.
 */
export function clearSessionCaches(): void {
  forgetSessionLookups();
  clearOrganizationsCache(browserStorage());
  clearClosedStores(browserStorage());
  clearOrganizationsClosedHere();
  clearPaymentProfileCaches(browserStorage());
  clearStockSettingsCaches(browserStorage());
  clearPeriodSummaryCaches(browserStorage());
  clearPlanNotice();
  // the plan's reading of the session that ended (`planRead` listens; the module is not imported here: it needs the client)
  notifyPlanUsageChanged();
  clearFirstSteps();
  forgetLargeCatalog();
  clearSaleDrafts(sessionStorageOrNull());
  clearSaleAttempts(sessionStorageOrNull());
  clearHistoryReturn(sessionStorageOrNull());
  clearListReturns(sessionStorageOrNull());
}

/** Leaves the page, forgetting what the session left in this browser. */
export type LeavePath = "/" | SignInPath;

export function leaveTo(path: LeavePath): void {
  forgetSessionCaches();
  window.location.assign(path);
}

/**
 * Leaves after the person chose "Sair" and the session was ended on purpose: the next opening without a session
 * says "Você saiu", not "Sua sessão acabou" (U-01).
 */
export function leaveAfterSignOut(path: LeavePath): void {
  writeSessionMarker("saiu");
  leaveTo(path);
}
