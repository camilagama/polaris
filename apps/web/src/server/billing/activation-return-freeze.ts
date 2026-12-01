import type {
  ActivationReturnFreezeReport,
  BillingStore,
} from "@polaris/db/billing-store";
import { logger } from "@polaris/observability/logger";
import { describeError } from "@polaris/observability/wide-event";

/**
 * The hourly freezing of the "came back" measure (ADR 0106, D9), in the maintenance lane that already runs: no cron
 * and no switch of its own, because it only writes counts that are already suppressed under k = 5. The database's
 * function decides which weeks are due by its own clock and skips the ones already frozen, so a run with nothing due
 * writes nothing. The log says only the outcome and the counts. A failure is logged with its class and code alone and
 * thrown as it came: the week stays without a row (unavailable, never 0) and the next hour tries again.
 */
export async function runActivationReturnFreeze(
  store: Pick<BillingStore, "freezeActivationReturns">
): Promise<ActivationReturnFreezeReport> {
  let report: ActivationReturnFreezeReport;
  try {
    report = await store.freezeActivationReturns();
  } catch (error: unknown) {
    logger.error("activation_return_freeze_failed", {
      ...describeError(error),
      outcome: "failure",
    });
    throw error;
  }
  logger.info("activation_return_freeze_complete", {
    frozen: report.frozen,
    outcome: "success",
    suppressed: report.suppressed,
  });
  return report;
}
