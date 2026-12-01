import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  OUTBOX_EVENT_TYPES,
  outboxIdempotencyKey,
} from "@polaris/domain/events/outbox";
import { queueForEventType } from "@polaris/domain/events/queue-envelope";
import { SCHEDULER_LANES } from "@polaris/domain/scheduling/scheduled-jobs";
import { logger } from "@polaris/observability/logger";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseWranglerConfig } from "../src/server/wrangler-config.testing";

const mocks = vi.hoisted(() => ({
  activationRecipientsClose: vi.fn(),
  activationStoreClose: vi.fn(),
  billingClose: vi.fn(),
  createActivationNoticeRecipientClient: vi.fn(),
  createActivationNoticeStore: vi.fn(),
  billingRecipientsClose: vi.fn(),
  createBillingNoticeRecipientClient: vi.fn(),
  createAuthLoginLockMaintenanceClient: vi.fn(),
  createAuthUnverifiedUserMaintenanceClient: vi.fn(),
  createBillingStore: vi.fn(),
  createClosureNoticeRecipientClient: vi.fn(),
  createMediaCleanupClient: vi.fn(),
  createOutboxClient: vi.fn(),
  createPrivacyMaintenanceClient: vi.fn(),
  dispatchOutbox: vi.fn(),
  handleActivationNotice: vi.fn(),
  handleBillingNotice: vi.fn(),
  handleClosureNotice: vi.fn(),
  handOverOwedBillingNotices: vi.fn(),
  handOverOwedClosureNotices: vi.fn(),
  handleRenewalCancelRequested: vi.fn(),
  loginLockClose: vi.fn(),
  loginLockExpire: vi.fn(),
  mediaClose: vi.fn(),
  outboxClose: vi.fn(),
  privacyClose: vi.fn(),
  recipientsClose: vi.fn(),
  rearmRenewalCancellations: vi.fn(),
  reconcileRemovedMedia: vi.fn(),
  reconcileStagedMedia: vi.fn(),
  runActivationReturnFreeze: vi.fn(),
  runActivationSweep: vi.fn(),
  runBillingMaintenance: vi.fn(),
  runDataExports: vi.fn(),
  runOrganizationPurges: vi.fn(),
  runPrivacyMaintenance: vi.fn(),
  runRefundSafetyNet: vi.fn(),
  runUnclaimedTrialSettlement: vi.fn(),
  runWooviReconciliation: vi.fn(),
  unverifiedUserClose: vi.fn(),
  unverifiedUserPurge: vi.fn(),
}));

vi.mock("@polaris/db/auth-login-lock-maintenance", () => ({
  createAuthLoginLockMaintenanceClient:
    mocks.createAuthLoginLockMaintenanceClient,
}));
vi.mock("@polaris/db/auth-unverified-user-maintenance", () => ({
  createAuthUnverifiedUserMaintenanceClient:
    mocks.createAuthUnverifiedUserMaintenanceClient,
}));
vi.mock("@polaris/db/billing-store", () => ({
  createBillingStore: mocks.createBillingStore,
}));
vi.mock("@polaris/db/media-cleanup", () => ({
  createMediaCleanupClient: mocks.createMediaCleanupClient,
}));
vi.mock("@polaris/db/outbox-dispatch", () => ({
  createOutboxClient: mocks.createOutboxClient,
}));
vi.mock("../src/server/queue/dispatcher", () => ({
  dispatchOutbox: mocks.dispatchOutbox,
}));
vi.mock("@polaris/db/privacy-maintenance", () => ({
  createPrivacyMaintenanceClient: mocks.createPrivacyMaintenanceClient,
}));
vi.mock("../src/server/privacy/data-export-job", () => ({
  runDataExports: mocks.runDataExports,
}));
vi.mock("../src/server/privacy/organization-purge-job", () => ({
  runOrganizationPurges: mocks.runOrganizationPurges,
}));
vi.mock("../src/server/privacy/closure-notice", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../src/server/privacy/closure-notice")
  >()),
  handleClosureNotice: mocks.handleClosureNotice,
  handOverOwedClosureNotices: mocks.handOverOwedClosureNotices,
}));
vi.mock("@polaris/db/billing-notice-recipient", () => ({
  createBillingNoticeRecipientClient: mocks.createBillingNoticeRecipientClient,
}));
vi.mock("../src/server/billing/notice-consumer", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../src/server/billing/notice-consumer")
  >()),
  handleBillingNotice: mocks.handleBillingNotice,
  handOverOwedBillingNotices: mocks.handOverOwedBillingNotices,
}));
vi.mock("@polaris/db/activation-notice-store", () => ({
  createActivationNoticeStore: mocks.createActivationNoticeStore,
}));
vi.mock("@polaris/db/activation-notice-recipient", () => ({
  createActivationNoticeRecipientClient:
    mocks.createActivationNoticeRecipientClient,
}));
vi.mock("../src/server/activation/notice-consumer", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../src/server/activation/notice-consumer")
  >()),
  handleActivationNotice: mocks.handleActivationNotice,
}));
vi.mock("@polaris/db/closure-notice-recipient", () => ({
  createClosureNoticeRecipientClient: mocks.createClosureNoticeRecipientClient,
}));
vi.mock("../src/server/privacy/data-export-reader", () => ({
  createClosedExportReader: vi.fn(() => vi.fn()),
  createRequesterReader: vi.fn(),
}));
vi.mock("../src/server/privacy/maintenance", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../src/server/privacy/maintenance")
  >()),
  runPrivacyMaintenance: mocks.runPrivacyMaintenance,
}));
vi.mock("../src/server/app", () => ({ app: { fetch: vi.fn() } }));
vi.mock("../src/server/media-reconciler", () => ({
  reconcileRemovedMedia: mocks.reconcileRemovedMedia,
  reconcileStagedMedia: mocks.reconcileStagedMedia,
}));
/** A pass of the refund safety net with nothing to do. */
const quietRefundNet = {
  pendingRefundIncidents: 0,
  providersNotConfigured: [],
  rearm: { exhausted: 0, failed: 0, rearmed: 0, scanned: 0 },
};

/** A handover of the billing notices with nothing owed. */
const quietHandover = {
  failed: 0,
  handedOver: 0,
  retry: 0,
  sent: 0,
  skipped: 0,
};

vi.mock("../src/server/billing/activation-return-freeze", () => ({
  runActivationReturnFreeze: mocks.runActivationReturnFreeze,
}));
vi.mock("../src/server/billing/activation-sweep", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../src/server/billing/activation-sweep")
  >()),
  runActivationSweep: mocks.runActivationSweep,
}));
vi.mock("../src/server/billing/maintenance", () => ({
  runBillingMaintenance: mocks.runBillingMaintenance,
  runRefundSafetyNet: mocks.runRefundSafetyNet,
  runUnclaimedTrialSettlement: mocks.runUnclaimedTrialSettlement,
  runWooviReconciliation: mocks.runWooviReconciliation,
}));
vi.mock("../src/server/billing/renewal-cancellation", () => ({
  handleRenewalCancelRequested: mocks.handleRenewalCancelRequested,
  rearmRenewalCancellations: mocks.rearmRenewalCancellations,
}));

const { default: worker } = await import("./index");
const { app } = await import("../src/server/app");

const configured = {
  BILLING_HYPERDRIVE: { connectionString: "postgresql://billing.invalid/db" },
  MEDIA_BUCKET: {},
  MEDIA_CLEANUP_HYPERDRIVE: {
    connectionString: "postgresql://cleanup.invalid/db",
  },
};

/** The billing e-mails on, with what they need (no real key, no real box). */
const billingEmailOn = {
  AUTH_EMAIL_FROM: "Polaris <avisos@example.invalid>",
  AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/db" },
  BETTER_AUTH_BASE_URL: "https://app.example.invalid",
  BILLING_SELF_SERVICE_ENABLED: "true",
  BILLING_SUPPORT_EMAIL: "suporte@example.invalid",
  RESEND_API_KEY: "re_not_a_key",
};

/** The scheduler's state as the database gives it: every job due, every lease free. */
function schedulerState() {
  return {
    claimScheduledJob: vi.fn().mockResolvedValue({
      missedWindows: 0,
      recovered: false,
      result: "claimed",
      token: "lease-token",
    }),
    completeScheduledJob: vi.fn().mockResolvedValue(true),
    releaseScheduledJob: vi.fn().mockResolvedValue(true),
  };
}

function runScheduled(env: Record<string, unknown>) {
  return worker.scheduled({} as ScheduledController, env as never);
}

describe("the scheduled maintenance", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.createOutboxClient.mockReturnValue({
      ...schedulerState(),
      close: mocks.outboxClose.mockResolvedValue(undefined),
    });
    mocks.createMediaCleanupClient.mockReturnValue({ close: mocks.mediaClose });
    mocks.mediaClose.mockResolvedValue(undefined);
    mocks.createBillingStore.mockReturnValue({ close: mocks.billingClose });
    mocks.billingClose.mockResolvedValue(undefined);
    mocks.reconcileStagedMedia.mockResolvedValue({});
    mocks.reconcileRemovedMedia.mockResolvedValue({});
    mocks.runBillingMaintenance.mockResolvedValue({});
    mocks.runUnclaimedTrialSettlement.mockResolvedValue(null);
    mocks.runRefundSafetyNet.mockResolvedValue(quietRefundNet);
    mocks.runWooviReconciliation.mockResolvedValue(null);
    mocks.handOverOwedBillingNotices.mockResolvedValue(quietHandover);
    mocks.createBillingNoticeRecipientClient.mockReturnValue({
      close: mocks.billingRecipientsClose,
    });
    mocks.billingRecipientsClose.mockResolvedValue(undefined);
    mocks.rearmRenewalCancellations.mockResolvedValue({
      inserted: 0,
      rearmed: 0,
    });
    mocks.createPrivacyMaintenanceClient.mockReturnValue({
      close: mocks.privacyClose,
    });
    mocks.privacyClose.mockResolvedValue(undefined);
    mocks.createClosureNoticeRecipientClient.mockReturnValue({
      close: mocks.recipientsClose,
    });
    mocks.recipientsClose.mockResolvedValue(undefined);
    mocks.handOverOwedClosureNotices.mockResolvedValue({
      failed: 0,
      handedOver: 0,
      notVerified: 0,
      retry: 0,
      sent: 0,
    });
    mocks.runPrivacyMaintenance.mockResolvedValue({ closedOrganizations: 0 });
    mocks.runDataExports.mockResolvedValue({
      deleted: 0,
      expired: 0,
      failed: 0,
      ready: 0,
    });
    mocks.runOrganizationPurges.mockResolvedValue({
      failed: 0,
      purged: 0,
      swept: 0,
    });
  });

  it("runs media and billing and finishes quietly when both succeed", async () => {
    await expect(runScheduled(configured)).resolves.toBeUndefined();

    expect(mocks.reconcileStagedMedia).toHaveBeenCalledTimes(1);
    expect(mocks.reconcileRemovedMedia).toHaveBeenCalledTimes(1);
    expect(mocks.runBillingMaintenance).toHaveBeenCalledTimes(1);
    expect(mocks.mediaClose).toHaveBeenCalledTimes(1);
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("labels the events with the environment the Worker variable names", async () => {
    mocks.reconcileStagedMedia.mockResolvedValue({ removed: 1 });

    await runScheduled({ ...configured, POLARIS_ENVIRONMENT: "staging" });

    const event = vi
      .mocked(console.info)
      .mock.calls.map(([entry]) => entry as Record<string, unknown>)
      .find((entry) => entry.event === "media_staging_reconciliation_complete");
    expect(event).toMatchObject({ environment: "staging" });
  });

  it("masks personal data and secrets in a job report that grew a field, through the real logger", async () => {
    // a report spread into the log (`{ ...report }`) carries whatever it grows
    mocks.reconcileStagedMedia.mockResolvedValue({
      removed: 2,
      customerEmail: "maria@example.com",
      detail: {
        lines: ["cliente 123.456.789-09", { note: "ligar 11 98888-7777" }],
      },
      note: "de 203.0.113.9 com Bearer abcdef0123456789",
      sessionToken: "s3cr3t-value",
      cause: new Error("falhou para joao@example.com", {
        cause: { password: "hunter2" },
      }),
    });

    await expect(runScheduled(configured)).resolves.toBeUndefined();

    const event = vi
      .mocked(console.info)
      .mock.calls.map(([entry]) => entry as Record<string, unknown>)
      .find((entry) => entry.event === "media_staging_reconciliation_complete");
    expect(event).toMatchObject({ removed: 2, service: "polaris-web" });
    const json = JSON.stringify(event);
    for (const secret of [
      "maria@example.com",
      "joao@example.com",
      "123.456.789-09",
      "98888-7777",
      "203.0.113.9",
      "abcdef0123456789",
      "s3cr3t-value",
      "hunter2",
    ]) {
      expect(json).not.toContain(secret);
    }
    expect(json).toContain("[REDACTED:");
  });

  it("still runs billing when media is not configured, and reports the media failure", async () => {
    await expect(
      runScheduled({ BILLING_HYPERDRIVE: configured.BILLING_HYPERDRIVE })
    ).rejects.toThrow("media_staging_reconciler_not_configured");

    expect(mocks.runBillingMaintenance).toHaveBeenCalledTimes(1);
  });

  it("still runs billing when media cannot even open its connection", async () => {
    mocks.createMediaCleanupClient.mockImplementation(() => {
      throw new Error("media_connection_failed");
    });

    await expect(runScheduled(configured)).rejects.toThrow(
      "media_connection_failed"
    );
    expect(mocks.runBillingMaintenance).toHaveBeenCalledTimes(1);
  });

  it("skips billing, without failing, where it is not provisioned", async () => {
    await expect(
      runScheduled({
        MEDIA_BUCKET: configured.MEDIA_BUCKET,
        MEDIA_CLEANUP_HYPERDRIVE: configured.MEDIA_CLEANUP_HYPERDRIVE,
      })
    ).resolves.toBeUndefined();

    expect(mocks.createBillingStore).not.toHaveBeenCalled();
    expect(mocks.runBillingMaintenance).not.toHaveBeenCalled();
  });

  it("settles the unclaimed trials after the maintenance, even when the maintenance failed", async () => {
    mocks.runBillingMaintenance.mockRejectedValue(
      new Error("billing_maintenance_incomplete")
    );

    await expect(runScheduled(configured)).rejects.toThrow(
      "billing_maintenance_incomplete"
    );
    expect(mocks.runUnclaimedTrialSettlement).toHaveBeenCalledTimes(1);
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("asks again for the renewal cancellations still owed, after the sweep and before the unclaimed trials", async () => {
    const order: string[] = [];
    mocks.runBillingMaintenance.mockImplementation(() => {
      order.push("maintenance");
      return Promise.resolve({});
    });
    mocks.rearmRenewalCancellations.mockImplementation(() => {
      order.push("rearm");
      return Promise.resolve({ inserted: 1, rearmed: 0 });
    });
    mocks.handOverOwedBillingNotices.mockImplementation(() => {
      order.push("handover");
      return Promise.resolve(quietHandover);
    });
    mocks.runWooviReconciliation.mockImplementation(() => {
      order.push("woovi");
      return Promise.resolve({
        applied: 0,
        failed: 0,
        organizations: 0,
        truncated: false,
      });
    });
    mocks.runUnclaimedTrialSettlement.mockImplementation(() => {
      order.push("unclaimed");
      return Promise.resolve(null);
    });
    mocks.runRefundSafetyNet.mockImplementation(() => {
      order.push("refund net");
      return Promise.resolve({
        pendingRefundIncidents: 0,
        providersNotConfigured: [],
        rearm: { exhausted: 0, failed: 0, rearmed: 0, scanned: 0 },
      });
    });

    await expect(runScheduled(configured)).resolves.toBeUndefined();
    expect(order).toEqual([
      "maintenance",
      "rearm",
      "refund net",
      "woovi",
      "unclaimed",
      "handover",
    ]);
    expect(mocks.rearmRenewalCancellations).toHaveBeenCalledWith(
      expect.objectContaining({ close: mocks.billingClose })
    );
  });

  it("hands the notices over last, and a handover that throws leaves the reconciliation and the settlement already done", async () => {
    const order: string[] = [];
    mocks.runWooviReconciliation.mockImplementation(() => {
      order.push("woovi");
      return Promise.resolve(null);
    });
    mocks.runUnclaimedTrialSettlement.mockImplementation(() => {
      order.push("unclaimed");
      return Promise.resolve(null);
    });
    mocks.handOverOwedBillingNotices.mockImplementation(() => {
      order.push("handover");
      return Promise.reject(new Error("handover_failed"));
    });

    await expect(runScheduled(configured)).rejects.toThrow("handover_failed");
    expect(order).toEqual(["woovi", "unclaimed", "handover"]);
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("reports a failed retry of the renewal cancellations, and still settles the unclaimed trials", async () => {
    mocks.rearmRenewalCancellations.mockRejectedValue(
      new Error("rearm_failed")
    );

    await expect(runScheduled(configured)).rejects.toThrow("rearm_failed");
    expect(mocks.runUnclaimedTrialSettlement).toHaveBeenCalledTimes(1);
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("reconciles Woovi every hour on the billing connection, and a failure makes the run incomplete without stopping the rest (ADR 0101, PR 6)", async () => {
    mocks.runWooviReconciliation.mockRejectedValue(
      new Error("billing_woovi_reconcile_incomplete")
    );

    await expect(runScheduled(configured)).rejects.toThrow(
      "billing_woovi_reconcile_incomplete"
    );
    expect(mocks.runWooviReconciliation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ close: mocks.billingClose })
    );
    expect(mocks.runUnclaimedTrialSettlement).toHaveBeenCalledTimes(1);
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("runs the refund safety net on the billing connection, and a failure makes the run incomplete without stopping the rest (ADR 0104)", async () => {
    mocks.runRefundSafetyNet.mockRejectedValue(
      new Error("billing_refund_safety_net_incomplete")
    );

    await expect(runScheduled(configured)).rejects.toThrow(
      "billing_refund_safety_net_incomplete"
    );
    expect(mocks.runRefundSafetyNet).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ close: mocks.billingClose })
    );
    expect(mocks.runWooviReconciliation).toHaveBeenCalledTimes(1);
    expect(mocks.runUnclaimedTrialSettlement).toHaveBeenCalledTimes(1);
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("runs each billing job once and no welcome sweep: the maintenance module has none to call", async () => {
    await expect(runScheduled(configured)).resolves.toBeUndefined();

    const jobs = [
      mocks.runBillingMaintenance,
      mocks.rearmRenewalCancellations,
      mocks.runRefundSafetyNet,
      mocks.runWooviReconciliation,
      mocks.runUnclaimedTrialSettlement,
    ];
    for (const job of jobs) {
      expect(job).toHaveBeenCalledTimes(1);
    }
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("sweeps the activation series on the billing connection with the Worker's switch, after the settlement and before the handover, and a failure makes the run incomplete without stopping the rest (ADR 0106)", async () => {
    const order: string[] = [];
    mocks.runUnclaimedTrialSettlement.mockImplementation(() => {
      order.push("settlement");
      return Promise.resolve(null);
    });
    mocks.runActivationSweep.mockImplementation(() => {
      order.push("activation");
      return Promise.reject(new Error("activation_sweep_failed"));
    });
    mocks.handOverOwedBillingNotices.mockImplementation(() => {
      order.push("handover");
      return Promise.resolve(quietHandover);
    });

    await expect(
      runScheduled({ ...configured, ACTIVATION_EMAILS_ENABLED: "false" })
    ).rejects.toThrow("activation_sweep_failed");

    expect(order).toEqual(["settlement", "activation", "handover"]);
    expect(mocks.runActivationSweep).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ ACTIVATION_EMAILS_ENABLED: "false" }),
      expect.objectContaining({ close: mocks.billingClose })
    );
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("freezes the weeks of the came-back measure on the billing connection after the activation sweep and before the handover (ADR 0106, D9)", async () => {
    const order: string[] = [];
    mocks.runActivationSweep.mockImplementation(() => {
      order.push("activation");
      return Promise.resolve({});
    });
    mocks.runActivationReturnFreeze.mockImplementation(() => {
      order.push("freeze");
      return Promise.resolve({ frozen: 0, suppressed: 0 });
    });
    mocks.handOverOwedBillingNotices.mockImplementation(() => {
      order.push("handover");
      return Promise.resolve(quietHandover);
    });
    mocks.createAuthLoginLockMaintenanceClient.mockReturnValue({
      close: mocks.loginLockClose.mockResolvedValue(undefined),
      expire: mocks.loginLockExpire.mockResolvedValue(0),
    });
    mocks.createAuthUnverifiedUserMaintenanceClient.mockReturnValue({
      close: mocks.unverifiedUserClose.mockResolvedValue(undefined),
      purge: mocks.unverifiedUserPurge.mockResolvedValue(0),
    });

    await expect(runScheduled(configured)).resolves.toBeUndefined();

    expect(order).toEqual(["activation", "freeze", "handover"]);
    expect(mocks.runActivationReturnFreeze).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ close: mocks.billingClose })
    );
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("a failed freezing makes the run incomplete and never stops the handover or the other jobs, and is not read as zero (ADR 0106, D9)", async () => {
    const order: string[] = [];
    mocks.runActivationSweep.mockImplementation(() => {
      order.push("activation");
      return Promise.resolve({});
    });
    mocks.runActivationReturnFreeze.mockImplementation(() => {
      order.push("freeze");
      return Promise.reject(new Error("activation_return_freeze_failed"));
    });
    mocks.handOverOwedBillingNotices.mockImplementation(() => {
      order.push("handover");
      return Promise.resolve(quietHandover);
    });

    await expect(runScheduled(configured)).rejects.toThrow(
      "activation_return_freeze_failed"
    );

    expect(order).toEqual(["activation", "freeze", "handover"]);
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);
  });

  it("hands the billing notices over on the billing connection, the e-mail only with its switch, and a failure makes the run incomplete without stopping the rest (ADR 0104)", async () => {
    mocks.handOverOwedBillingNotices.mockRejectedValue(
      new Error("handover_failed")
    );
    await expect(runScheduled(configured)).rejects.toThrow("handover_failed");
    const [off] = mocks.handOverOwedBillingNotices.mock.calls[0] ?? [];
    expect(off.billingEmail).toBeNull();
    expect(mocks.createBillingNoticeRecipientClient).not.toHaveBeenCalled();
    expect(mocks.runWooviReconciliation).toHaveBeenCalledTimes(1);
    expect(mocks.runUnclaimedTrialSettlement).toHaveBeenCalledTimes(1);
    expect(mocks.billingClose).toHaveBeenCalledTimes(1);

    mocks.handOverOwedBillingNotices.mockResolvedValue(quietHandover);
    // the authentication role also runs its own jobs in this tick
    mocks.createAuthLoginLockMaintenanceClient.mockReturnValue({
      close: mocks.loginLockClose.mockResolvedValue(undefined),
      expire: mocks.loginLockExpire.mockResolvedValue(0),
    });
    mocks.createAuthUnverifiedUserMaintenanceClient.mockReturnValue({
      close: mocks.unverifiedUserClose.mockResolvedValue(undefined),
      purge: mocks.unverifiedUserPurge.mockResolvedValue(0),
    });
    await expect(
      runScheduled({ ...configured, ...billingEmailOn })
    ).resolves.toBeUndefined();
    const [on] = mocks.handOverOwedBillingNotices.mock.calls[1] ?? [];
    expect(on.billingEmail?.supportEmail).toBe("suporte@example.invalid");
    expect(mocks.createBillingNoticeRecipientClient).toHaveBeenCalledWith(
      "postgresql://auth.invalid/db"
    );
    expect(mocks.billingRecipientsClose).toHaveBeenCalledTimes(1);
  });

  it("reports a failed settling of the unclaimed trials", async () => {
    mocks.runUnclaimedTrialSettlement.mockRejectedValue(
      new Error("billing_unclaimed_trials_incomplete")
    );

    await expect(runScheduled(configured)).rejects.toThrow(
      "billing_unclaimed_trials_incomplete"
    );
    expect(mocks.runBillingMaintenance).toHaveBeenCalledTimes(1);
  });

  it("does not let a connection that fails to close replace what the job found", async () => {
    mocks.runBillingMaintenance.mockRejectedValue(
      new Error("billing_maintenance_incomplete")
    );
    mocks.billingClose.mockRejectedValue(new Error("close_failed"));
    mocks.mediaClose.mockRejectedValue(new Error("close_failed"));

    await expect(runScheduled(configured)).rejects.toThrow(
      "billing_maintenance_incomplete"
    );
  });

  it("reports both failures when media and billing both fail", async () => {
    mocks.reconcileStagedMedia.mockRejectedValue(new Error("staged_failed"));
    mocks.runBillingMaintenance.mockRejectedValue(new Error("billing_failed"));

    const error = await runScheduled(configured).catch(
      (cause: unknown) => cause
    );

    expect(error).toBeInstanceOf(AggregateError);
    expect(
      (error as AggregateError).errors.map((entry: Error) => entry.message)
    ).toEqual(["staged_failed", "billing_failed"]);
    // the removed-media reconciler ran although the staged one failed
    expect(mocks.reconcileRemovedMedia).toHaveBeenCalledTimes(1);
  });

  describe("the privacy job", () => {
    const privacy = {
      PRIVACY_HYPERDRIVE: {
        connectionString: "postgresql://privacy.invalid/db",
      },
    };

    it("marks expired closures as closed and closes its connection", async () => {
      await expect(
        runScheduled({ ...configured, ...privacy })
      ).resolves.toBeUndefined();

      expect(mocks.createPrivacyMaintenanceClient).toHaveBeenCalledWith(
        privacy.PRIVACY_HYPERDRIVE.connectionString
      );
      expect(mocks.runPrivacyMaintenance).toHaveBeenCalledTimes(1);
      expect(mocks.privacyClose).toHaveBeenCalledTimes(1);
    });

    const emailOn = {
      AUTH_EMAIL_FROM: "Polaris <avisos@example.invalid>",
      AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/db" },
      BETTER_AUTH_BASE_URL: "https://app.example.invalid",
      CLOSURE_NOTICE_EMAIL_ENABLED: "true",
      RESEND_API_KEY: "re_not_a_key",
    };

    it("hands the owed closure notices over only with the e-mail on, through the authentication role, and closes it (ADR 0102, amended)", async () => {
      // the authentication role also runs the expiry of the sign-in lock on the same tick
      mocks.createAuthLoginLockMaintenanceClient.mockReturnValue({
        close: mocks.loginLockClose.mockResolvedValue(undefined),
        expire: mocks.loginLockExpire.mockResolvedValue(0),
      });
      mocks.createAuthUnverifiedUserMaintenanceClient.mockReturnValue({
        close: mocks.unverifiedUserClose.mockResolvedValue(undefined),
        purge: mocks.unverifiedUserPurge.mockResolvedValue(0),
      });
      await runScheduled({ ...configured, ...privacy });
      await runScheduled({
        ...configured,
        ...privacy,
        ...emailOn,
        CLOSURE_NOTICE_EMAIL_ENABLED: "TRUE",
      });
      const { AUTH_HYPERDRIVE: _auth, ...withoutAuth } = emailOn;
      await runScheduled({ ...configured, ...privacy, ...withoutAuth });
      expect(mocks.handOverOwedClosureNotices).not.toHaveBeenCalled();
      expect(mocks.createClosureNoticeRecipientClient).not.toHaveBeenCalled();

      await runScheduled({ ...configured, ...privacy, ...emailOn });
      expect(mocks.createClosureNoticeRecipientClient).toHaveBeenCalledWith(
        emailOn.AUTH_HYPERDRIVE.connectionString
      );
      expect(mocks.handOverOwedClosureNotices).toHaveBeenCalledTimes(1);
      const [dependencies] =
        mocks.handOverOwedClosureNotices.mock.calls[0] ?? [];
      expect(dependencies.email.config).toEqual({
        apiKey: emailOn.RESEND_API_KEY,
        appOrigin: emailOn.BETTER_AUTH_BASE_URL,
        from: emailOn.AUTH_EMAIL_FROM,
      });
      expect(mocks.recipientsClose).toHaveBeenCalledTimes(1);
    });

    it("reports a failed handover without stopping the rest of the privacy job", async () => {
      mocks.createAuthLoginLockMaintenanceClient.mockReturnValue({
        close: mocks.loginLockClose.mockResolvedValue(undefined),
        expire: mocks.loginLockExpire.mockResolvedValue(0),
      });
      mocks.createAuthUnverifiedUserMaintenanceClient.mockReturnValue({
        close: mocks.unverifiedUserClose.mockResolvedValue(undefined),
        purge: mocks.unverifiedUserPurge.mockResolvedValue(0),
      });
      mocks.handOverOwedClosureNotices.mockRejectedValueOnce(
        new Error("handover_failed")
      );
      const error = await runScheduled({
        ...configured,
        ...privacy,
        ...emailOn,
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      expect(mocks.runOrganizationPurges).toHaveBeenCalledTimes(1);
      expect(mocks.recipientsClose).toHaveBeenCalledTimes(1);
      expect(mocks.privacyClose).toHaveBeenCalledTimes(1);
    });

    it("leaves the automatic schedule of the purge off unless the switch says exactly true (ADR 0102)", async () => {
      await runScheduled({ ...configured, ...privacy });
      await runScheduled({
        ...configured,
        ...privacy,
        CLOSURE_AUTO_PURGE_ENABLED: "false",
      });
      await runScheduled({
        ...configured,
        ...privacy,
        CLOSURE_AUTO_PURGE_ENABLED: "true",
      });
      expect(
        mocks.runPrivacyMaintenance.mock.calls.map((call) => call[1])
      ).toEqual([
        { autoPurgeEnabled: false },
        { autoPurgeEnabled: false },
        { autoPurgeEnabled: true },
      ]);
    });

    it("warns when more than 5 stores entered the purge on their own in a day", async () => {
      const report = (scheduledPurgesLastDay: number) => ({
        closedOrganizations: 0,
        closureNoticesOverdue: 0,
        overduePurges: 0,
        purgeSchedulingEnabled: true,
        purgesHeldBack: 0,
        scheduledPurges: 1,
        scheduledPurgesLastDay,
      });
      mocks.runPrivacyMaintenance.mockResolvedValueOnce(report(5));
      await runScheduled({ ...configured, ...privacy });
      expect(console.warn).not.toHaveBeenCalledWith(
        expect.objectContaining({ event: "closure_auto_purge_volume_high" })
      );
      mocks.runPrivacyMaintenance.mockResolvedValueOnce(report(6));
      await runScheduled({ ...configured, ...privacy });
      expect(console.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          event: "closure_auto_purge_volume_high",
          scheduledPurgesLastDay: 6,
        })
      );
    });

    it("warns when a closed store is still waiting 30 days after D with no legal hold", async () => {
      const report = (overduePurges: number, closureNoticesOverdue = 0) => ({
        closedOrganizations: 0,
        closureNoticesOverdue,
        overduePurges,
        purgeSchedulingEnabled: true,
        purgesHeldBack: 0,
        scheduledPurges: 0,
        scheduledPurgesLastDay: 0,
      });
      mocks.runPrivacyMaintenance.mockResolvedValueOnce(report(0));
      await runScheduled({ ...configured, ...privacy });
      expect(console.warn).not.toHaveBeenCalledWith(
        expect.objectContaining({ event: "closure_purge_overdue" })
      );
      mocks.runPrivacyMaintenance.mockResolvedValueOnce(report(2));
      await runScheduled({ ...configured, ...privacy });
      expect(console.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          event: "closure_purge_overdue",
          overduePurges: 2,
        })
      );
    });

    it("warns when a notice of the closure is still owed days after its date, with no store left behind", async () => {
      mocks.runPrivacyMaintenance.mockResolvedValueOnce({
        closedOrganizations: 0,
        closureNoticesOverdue: 3,
        overduePurges: 0,
        purgeSchedulingEnabled: false,
        purgesHeldBack: 0,
        scheduledPurges: 0,
        scheduledPurgesLastDay: 0,
      });
      await runScheduled({ ...configured, ...privacy });
      expect(console.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          closureNoticesOverdue: 3,
          event: "closure_purge_overdue",
          overduePurges: 0,
        })
      );
    });

    it("warns when a scheduled purge is held back past its time, with the automatic switch off", async () => {
      mocks.runPrivacyMaintenance.mockResolvedValueOnce({
        closedOrganizations: 0,
        closureNoticesOverdue: 0,
        overduePurges: 0,
        purgeSchedulingEnabled: false,
        purgesHeldBack: 2,
        scheduledPurges: 0,
        scheduledPurgesLastDay: 0,
      });
      await runScheduled({ ...configured, ...privacy });
      expect(console.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          event: "closure_purge_overdue",
          purgesHeldBack: 2,
        })
      );
    });

    it("warns purge-parado, with no store named, when a purge was claimed over and over with no step done", async () => {
      const report = (stalledPurges: number) => ({
        closedOrganizations: 0,
        closureNoticesOverdue: 0,
        overduePurges: 0,
        purgeSchedulingEnabled: false,
        purgesHeldBack: 0,
        scheduledPurges: 0,
        scheduledPurgesLastDay: 0,
        stalledPurges,
      });
      mocks.runPrivacyMaintenance.mockResolvedValueOnce(report(0));
      await runScheduled({ ...configured, ...privacy });
      expect(console.warn).not.toHaveBeenCalledWith(
        expect.objectContaining({ event: "organization_purge_stalled" })
      );
      mocks.runPrivacyMaintenance.mockResolvedValueOnce(report(2));
      await runScheduled({ ...configured, ...privacy });
      const emitted = vi
        .mocked(console.warn)
        .mock.calls.map((call) =>
          typeof call[0] === "string" ? JSON.parse(call[0]) : call[0]
        )
        .filter((entry) => entry.event === "organization_purge_stalled");
      expect(emitted).toHaveLength(1);
      expect(
        Object.keys(emitted[0]).filter((key) =>
          key.toLowerCase().includes("organization")
        )
      ).toEqual([]);
      expect(emitted[0]).toMatchObject({ source: "no_log", stalledPurges: 2 });
    });

    it("is skipped, without failing, where the privacy role is not provisioned", async () => {
      await expect(runScheduled(configured)).resolves.toBeUndefined();

      expect(mocks.createPrivacyMaintenanceClient).not.toHaveBeenCalled();
      expect(mocks.runPrivacyMaintenance).not.toHaveBeenCalled();
    });

    it("reports its failure without stopping media or billing", async () => {
      mocks.runPrivacyMaintenance.mockRejectedValue(
        new Error("privacy_failed")
      );
      mocks.privacyClose.mockRejectedValue(new Error("close_failed"));

      await expect(runScheduled({ ...configured, ...privacy })).rejects.toThrow(
        "privacy_failed"
      );

      expect(mocks.runBillingMaintenance).toHaveBeenCalledTimes(1);
      expect(mocks.reconcileStagedMedia).toHaveBeenCalledTimes(1);
    });

    it("builds the data exports on the same connection, with the bucket and the current time", async () => {
      await expect(
        runScheduled({ ...configured, ...privacy })
      ).resolves.toBeUndefined();

      expect(mocks.runDataExports).toHaveBeenCalledTimes(1);
      expect(mocks.runDataExports).toHaveBeenCalledWith(
        expect.objectContaining({
          bucket: configured.MEDIA_BUCKET,
          client: expect.objectContaining({ close: mocks.privacyClose }),
          // a closed organization's copy is read through the privacy role (ADR 0081)
          readClosedExport: expect.any(Function),
        })
      );
      expect(mocks.createPrivacyMaintenanceClient).toHaveBeenCalledTimes(1);
      expect(mocks.privacyClose).toHaveBeenCalledTimes(1);
    });

    it("skips the data exports, without failing, where there is no bucket", async () => {
      await expect(
        runScheduled({
          ...privacy,
          BILLING_HYPERDRIVE: configured.BILLING_HYPERDRIVE,
        })
      ).rejects.toThrow("media_staging_reconciler_not_configured");

      expect(mocks.runDataExports).not.toHaveBeenCalled();
      expect(mocks.runOrganizationPurges).not.toHaveBeenCalled();
      expect(mocks.runPrivacyMaintenance).toHaveBeenCalledTimes(1);
    });

    it("runs the scheduled purges on the same connection, after the exports, with the bucket", async () => {
      await expect(
        runScheduled({ ...configured, ...privacy })
      ).resolves.toBeUndefined();

      expect(mocks.runOrganizationPurges).toHaveBeenCalledTimes(1);
      expect(mocks.runOrganizationPurges).toHaveBeenCalledWith(
        expect.objectContaining({
          bucket: configured.MEDIA_BUCKET,
          client: expect.objectContaining({ close: mocks.privacyClose }),
        })
      );
      expect(
        mocks.runDataExports.mock.invocationCallOrder[0] ?? 0
      ).toBeLessThan(
        mocks.runOrganizationPurges.mock.invocationCallOrder[0] ?? 0
      );
      expect(mocks.privacyClose).toHaveBeenCalledTimes(1);
    });

    it("still runs the purges when the exports fail, and reports both failures", async () => {
      mocks.runDataExports.mockRejectedValue(new Error("export_failed"));
      mocks.runOrganizationPurges.mockRejectedValue(new Error("purge_failed"));

      const error = await runScheduled({ ...configured, ...privacy }).catch(
        (cause: unknown) => cause
      );

      expect(error).toBeInstanceOf(AggregateError);
      expect(
        (error as AggregateError).errors.map((entry: Error) => entry.message)
      ).toEqual(["export_failed", "purge_failed"]);
      expect(mocks.privacyClose).toHaveBeenCalledTimes(1);
    });

    it("reports a data export failure without hiding the closures or stopping the rest", async () => {
      mocks.runDataExports.mockRejectedValue(new Error("export_failed"));

      await expect(runScheduled({ ...configured, ...privacy })).rejects.toThrow(
        "export_failed"
      );

      expect(mocks.runPrivacyMaintenance).toHaveBeenCalledTimes(1);
      expect(mocks.privacyClose).toHaveBeenCalledTimes(1);
      expect(mocks.runBillingMaintenance).toHaveBeenCalledTimes(1);
    });

    it("still runs the data exports when the closure sweep fails, and reports both", async () => {
      mocks.runPrivacyMaintenance.mockRejectedValue(new Error("sweep_failed"));
      mocks.runDataExports.mockRejectedValue(new Error("export_failed"));

      const error = await runScheduled({ ...configured, ...privacy }).catch(
        (cause: unknown) => cause
      );

      expect(error).toBeInstanceOf(AggregateError);
      expect(
        (error as AggregateError).errors.map((entry: Error) => entry.message)
      ).toEqual(["sweep_failed", "export_failed"]);
    });

    describe("with the queue path live", () => {
      const live = {
        ...configured,
        ...privacy,
        OUTBOX_HYPERDRIVE: {
          connectionString: "postgresql://outbox.invalid/db",
        },
        QUEUE_DEFAULT: { sendBatch: vi.fn() },
      };

      it("re-arms the export events and only sweeps, leaving the build to the consumer", async () => {
        const rearm = vi.fn().mockResolvedValue(0);
        mocks.createPrivacyMaintenanceClient.mockReturnValue({
          close: mocks.privacyClose,
          rearmDataExportEvents: rearm,
        });

        await expect(runScheduled(live)).resolves.toBeUndefined();

        expect(rearm).toHaveBeenCalledOnce();
        expect(rearm).toHaveBeenCalledWith(1800, 100);
        expect(mocks.runDataExports).toHaveBeenCalledOnce();
        expect(mocks.runDataExports).toHaveBeenCalledWith(
          expect.objectContaining({ maxExports: 0 })
        );
      });

      it("reports a failed re-arm without stopping the sweep", async () => {
        mocks.createPrivacyMaintenanceClient.mockReturnValue({
          close: mocks.privacyClose,
          rearmDataExportEvents: vi
            .fn()
            .mockRejectedValue(new Error("rearm_failed")),
        });

        await expect(runScheduled(live)).rejects.toThrow("rearm_failed");

        expect(mocks.runDataExports).toHaveBeenCalledOnce();
        expect(mocks.privacyClose).toHaveBeenCalledOnce();
      });
    });

    it.each([
      ["the outbox role", { QUEUE_DEFAULT: { sendBatch: vi.fn() } }],
      [
        "the default queue",
        {
          OUTBOX_HYPERDRIVE: { connectionString: "postgresql://o.invalid/db" },
        },
      ],
    ])(
      "builds as before, with no re-arm, when %s is missing",
      async (_name, extra) => {
        const rearm = vi.fn();
        mocks.createPrivacyMaintenanceClient.mockReturnValue({
          close: mocks.privacyClose,
          rearmDataExportEvents: rearm,
        });

        await expect(
          runScheduled({ ...configured, ...privacy, ...extra })
        ).resolves.toBeUndefined();

        expect(rearm).not.toHaveBeenCalled();
        const [options] = mocks.runDataExports.mock.calls[0] ?? [];
        expect(options).not.toHaveProperty("maxExports");
      }
    );

    it("reports a connection that cannot be opened", async () => {
      mocks.createPrivacyMaintenanceClient.mockImplementation(() => {
        throw new Error("privacy_connection_failed");
      });

      await expect(runScheduled({ ...configured, ...privacy })).rejects.toThrow(
        "privacy_connection_failed"
      );
      expect(mocks.runBillingMaintenance).toHaveBeenCalledTimes(1);
    });
  });
});

describe("the outbox cron", () => {
  const outbox = {
    OUTBOX_HYPERDRIVE: { connectionString: "postgresql://outbox.invalid/db" },
  };
  const OUTBOX_CRON = "19 * * * *";
  const everything = {
    ...configured,
    ...outbox,
    PRIVACY_HYPERDRIVE: { connectionString: "postgresql://privacy.invalid/db" },
  };
  let client: ReturnType<typeof schedulerState> & {
    close: ReturnType<typeof vi.fn>;
    expireProcessing: ReturnType<typeof vi.fn>;
    recordExhaustedOutboxEvents: ReturnType<typeof vi.fn>;
  };

  const runCron = (cron: string | undefined, env: Record<string, unknown>) =>
    worker.scheduled(
      (cron === undefined ? {} : { cron }) as ScheduledController,
      env as never
    );

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.runRefundSafetyNet.mockResolvedValue(quietRefundNet);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    client = {
      ...schedulerState(),
      close: mocks.outboxClose.mockResolvedValue(undefined),
      expireProcessing: vi.fn().mockResolvedValue(0),
      recordExhaustedOutboxEvents: vi.fn().mockResolvedValue(0),
    };
    mocks.createOutboxClient.mockReturnValue(client);
    mocks.dispatchOutbox.mockResolvedValue({ claimed: 0 });
    mocks.createMediaCleanupClient.mockReturnValue({ close: mocks.mediaClose });
    mocks.mediaClose.mockResolvedValue(undefined);
    mocks.createBillingStore.mockReturnValue({ close: mocks.billingClose });
    mocks.billingClose.mockResolvedValue(undefined);
    mocks.reconcileStagedMedia.mockResolvedValue({});
    mocks.reconcileRemovedMedia.mockResolvedValue({});
    mocks.runBillingMaintenance.mockResolvedValue({});
    mocks.createPrivacyMaintenanceClient.mockReturnValue({
      close: mocks.privacyClose,
    });
    mocks.privacyClose.mockResolvedValue(undefined);
    mocks.runPrivacyMaintenance.mockResolvedValue({});
    mocks.runDataExports.mockResolvedValue({});
  });

  it("runs only the dispatcher and the expiry of the processing records, and closes its connection", async () => {
    await expect(runCron(OUTBOX_CRON, everything)).resolves.toBeUndefined();

    expect(mocks.createOutboxClient).toHaveBeenCalledWith(
      outbox.OUTBOX_HYPERDRIVE.connectionString
    );
    expect(mocks.dispatchOutbox).toHaveBeenCalledOnce();
    expect(mocks.dispatchOutbox).toHaveBeenCalledWith(
      expect.objectContaining({ store: client })
    );
    expect(client.expireProcessing).toHaveBeenCalledOnce();
    expect(client.expireProcessing).toHaveBeenCalledWith(168, 500);
    expect(mocks.outboxClose).toHaveBeenCalledOnce();
    expect(mocks.reconcileStagedMedia).not.toHaveBeenCalled();
    expect(mocks.runBillingMaintenance).not.toHaveBeenCalled();
    expect(mocks.runPrivacyMaintenance).not.toHaveBeenCalled();
    expect(mocks.runDataExports).not.toHaveBeenCalled();
  });

  it("hands the dispatcher the queues that are bound", async () => {
    const queues = {
      QUEUE_CRITICAL: { sendBatch: vi.fn() },
      QUEUE_DEFAULT: { sendBatch: vi.fn() },
      QUEUE_MEDIA: { sendBatch: vi.fn() },
    };
    await runCron(OUTBOX_CRON, { ...outbox, ...queues });
    expect(mocks.dispatchOutbox).toHaveBeenCalledWith(
      expect.objectContaining({
        queues: {
          critical: queues.QUEUE_CRITICAL,
          default: queues.QUEUE_DEFAULT,
          media: queues.QUEUE_MEDIA,
        },
      })
    );
  });

  it("warns and finishes where the outbox role is not provisioned", async () => {
    await expect(runCron(OUTBOX_CRON, {})).resolves.toBeUndefined();

    expect(console.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "outbox_dispatch_not_configured" })
    );
    expect(mocks.createOutboxClient).not.toHaveBeenCalled();
    expect(mocks.dispatchOutbox).not.toHaveBeenCalled();
  });

  it("throws a dispatch failure, but still expires the records and closes", async () => {
    mocks.dispatchOutbox.mockRejectedValue(new Error("dispatch_failed"));

    await expect(runCron(OUTBOX_CRON, outbox)).rejects.toThrow(
      "dispatch_failed"
    );

    expect(client.expireProcessing).toHaveBeenCalledOnce();
    expect(mocks.outboxClose).toHaveBeenCalledOnce();
  });

  it("records the events past the attempt cap after the dispatcher, 100 at a time, and warns only when some were new", async () => {
    const order: string[] = [];
    mocks.dispatchOutbox.mockImplementation(() => {
      order.push("dispatch");
      return Promise.resolve({ claimed: 0 });
    });
    client.recordExhaustedOutboxEvents.mockImplementation(() => {
      order.push("exhausted");
      return Promise.resolve(0);
    });
    client.expireProcessing.mockImplementation(() => {
      order.push("expire");
      return Promise.resolve(0);
    });

    await expect(runCron(OUTBOX_CRON, outbox)).resolves.toBeUndefined();

    expect(client.recordExhaustedOutboxEvents).toHaveBeenCalledOnce();
    expect(client.recordExhaustedOutboxEvents).toHaveBeenCalledWith(100);
    expect(order).toEqual(["dispatch", "exhausted", "expire"]);
    expect(console.warn).not.toHaveBeenCalledWith(
      expect.objectContaining({ event: "outbox_events_exhausted" })
    );

    client.recordExhaustedOutboxEvents.mockResolvedValue(3);
    await runCron(OUTBOX_CRON, outbox);
    expect(console.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "outbox_events_exhausted", recorded: 3 })
    );
  });

  it("still expires the records, and closes, when recording the exhausted events fails, and throws that failure", async () => {
    client.recordExhaustedOutboxEvents.mockRejectedValue(
      new Error("exhausted_failed")
    );

    await expect(runCron(OUTBOX_CRON, outbox)).rejects.toThrow(
      "exhausted_failed"
    );

    expect(client.expireProcessing).toHaveBeenCalledOnce();
    expect(mocks.outboxClose).toHaveBeenCalledOnce();
  });

  it("throws the dispatch and the exhausted-events failures together", async () => {
    mocks.dispatchOutbox.mockRejectedValue(new Error("dispatch_failed"));
    client.recordExhaustedOutboxEvents.mockRejectedValue(
      new Error("exhausted_failed")
    );

    const error = await runCron(OUTBOX_CRON, outbox).catch(
      (cause: unknown) => cause
    );

    expect(error).toBeInstanceOf(AggregateError);
    expect(
      (error as AggregateError).errors.map((entry: Error) => entry.message)
    ).toEqual(["dispatch_failed", "exhausted_failed"]);
    expect(client.expireProcessing).toHaveBeenCalledOnce();
  });

  it("reports a connection that cannot be opened", async () => {
    mocks.createOutboxClient.mockImplementation(() => {
      throw new Error("outbox_connection_failed");
    });

    await expect(runCron(OUTBOX_CRON, outbox)).rejects.toThrow(
      "outbox_connection_failed"
    );
    expect(mocks.dispatchOutbox).not.toHaveBeenCalled();
  });

  it.each([
    ["the hourly cron", "17 * * * *"],
    ["no cron at all", undefined],
  ])(
    "runs the maintenance as before, not the dispatcher, on %s",
    async (_name, cron) => {
      await expect(runCron(cron, everything)).resolves.toBeUndefined();

      expect(mocks.reconcileStagedMedia).toHaveBeenCalledOnce();
      expect(mocks.runBillingMaintenance).toHaveBeenCalledOnce();
      expect(mocks.runPrivacyMaintenance).toHaveBeenCalledOnce();
      expect(mocks.dispatchOutbox).not.toHaveBeenCalled();
      expect(client.expireProcessing).not.toHaveBeenCalled();
    }
  );
});

describe("the queue consumer", () => {
  const privacy = {
    PRIVACY_HYPERDRIVE: { connectionString: "postgresql://privacy.invalid/db" },
  };
  const exportEvent = {
    attempt: 1,
    correlationId: "req-1",
    event: { exportId: "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b" },
    eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2c",
    idempotencyKey:
      "data_export.requested:0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b",
    organizationId: "org_1",
    type: "data_export.requested",
    version: 1,
  };

  function message(body: unknown) {
    return { ack: vi.fn(), attempts: 1, body, id: "m", retry: vi.fn() };
  }

  function runQueue(env: Record<string, unknown>, ...sent: unknown[]) {
    return worker.queue(
      { messages: sent, queue: "polaris-default" } as never,
      env as never
    );
  }

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.runRefundSafetyNet.mockResolvedValue(quietRefundNet);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.createPrivacyMaintenanceClient.mockReturnValue({
      close: mocks.privacyClose,
    });
    mocks.privacyClose.mockResolvedValue(undefined);
    mocks.createClosureNoticeRecipientClient.mockReturnValue({
      close: mocks.recipientsClose,
    });
    mocks.recipientsClose.mockResolvedValue(undefined);
    mocks.runDataExports.mockResolvedValue({
      deleted: 0,
      expired: 0,
      failed: 0,
      ready: 1,
    });
  });

  it("runs the data export job for a data_export.requested message and acks it", async () => {
    const exportId = "0199a1b2-c3d4-7e5f-8a6b-ffffffffffff";
    const sent = message({
      ...exportEvent,
      event: { exportId },
      idempotencyKey: `data_export.requested:${exportId}`,
    });
    await runQueue({ ...configured, ...privacy }, sent);

    expect(mocks.runDataExports).toHaveBeenCalledTimes(1);
    // that export only, by ID and organization, and no sweep of expired exports (the hourly run's)
    expect(mocks.runDataExports).toHaveBeenCalledWith(
      expect.objectContaining({
        sweep: false,
        target: {
          exportId,
          organizationId: "org_1",
        },
      })
    );
    expect(mocks.privacyClose).toHaveBeenCalledTimes(1);
    expect(sent.ack).toHaveBeenCalledTimes(1);
    expect(sent.retry).not.toHaveBeenCalled();
    // the consumer only starts the export: nothing else of the hourly run
    expect(mocks.runPrivacyMaintenance).not.toHaveBeenCalled();
    expect(mocks.runBillingMaintenance).not.toHaveBeenCalled();
  });

  it("retries, and closes the connection, when the job fails", async () => {
    mocks.runDataExports.mockRejectedValue(new Error("export_failed"));
    const sent = message({
      ...exportEvent,
      event: { exportId: "0199a1b2-c3d4-7e5f-8a6b-aaaaaaaaaaaa" },
      idempotencyKey:
        "data_export.requested:0199a1b2-c3d4-7e5f-8a6b-aaaaaaaaaaaa",
    });
    await runQueue({ ...configured, ...privacy }, sent);

    expect(sent.retry).toHaveBeenCalledTimes(1);
    expect(sent.ack).not.toHaveBeenCalled();
    expect(mocks.privacyClose).toHaveBeenCalledTimes(1);
  });

  it("acks without running where exports are not provisioned", async () => {
    const sent = message({
      ...exportEvent,
      event: { exportId: "0199a1b2-c3d4-7e5f-8a6b-bbbbbbbbbbbb" },
      idempotencyKey:
        "data_export.requested:0199a1b2-c3d4-7e5f-8a6b-bbbbbbbbbbbb",
    });
    await runQueue({}, sent);

    expect(mocks.runDataExports).not.toHaveBeenCalled();
    expect(sent.ack).toHaveBeenCalledTimes(1);
  });

  it("acks without running a message whose body names another export than its key", async () => {
    const sent = message({
      ...exportEvent,
      event: { exportId: "0199a1b2-c3d4-7e5f-8a6b-dddddddddddd" },
      idempotencyKey:
        "data_export.requested:0199a1b2-c3d4-7e5f-8a6b-eeeeeeeeeeee",
    });
    await runQueue({ ...configured, ...privacy }, sent);

    expect(mocks.runDataExports).not.toHaveBeenCalled();
    expect(sent.ack).toHaveBeenCalledTimes(1);
    expect(sent.retry).not.toHaveBeenCalled();
  });

  it("warns when the ledger is only in memory", async () => {
    await runQueue({ ...configured, ...privacy }, message(exportEvent));

    expect(console.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "queue_ledger_in_memory" })
    );
  });

  it("acks a body that is not an envelope and runs nothing", async () => {
    const sent = message({ type: "data_export.requested" });
    await runQueue({ ...configured, ...privacy }, sent);

    expect(mocks.runDataExports).not.toHaveBeenCalled();
    expect(sent.ack).toHaveBeenCalledTimes(1);
  });

  describe("a handler for every type of the outbox", () => {
    const noticeId = "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a40";
    const requestedAt = 1_792_457_258_261;
    const bodies: Record<
      (typeof OUTBOX_EVENT_TYPES)[number],
      { entity: string; event: Record<string, string | number> }
    > = {
      "activation.notice": { entity: noticeId, event: { noticeId } },
      "billing.notice": { entity: noticeId, event: { noticeId } },
      "billing.renewal_cancel_requested": {
        entity: String(requestedAt),
        event: { requestedAt },
      },
      "data_export.requested": {
        entity: noticeId,
        event: { exportId: noticeId },
      },
      "organization.closure_notice": { entity: noticeId, event: { noticeId } },
    };

    it("is described here for each type the domain has: a new type fails until its body is", () => {
      expect(Object.keys(bodies).sort()).toEqual(
        [...OUTBOX_EVENT_TYPES].sort()
      );
    });

    it.each(OUTBOX_EVENT_TYPES)(
      "binds one for %s: it does not spin on queue_handler_missing until the dead-letter queue",
      async (type) => {
        const { entity, event } = bodies[type];
        const sent = message({
          attempt: 1,
          correlationId: "req-all",
          event,
          eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a41",
          idempotencyKey: outboxIdempotencyKey(type, entity),
          organizationId: "org_1",
          type,
          version: 1,
        });
        // on the queue of its type, with nothing provisioned: the handler runs, finds nothing to do and acks
        await worker.queue(
          {
            messages: [sent],
            queue: `polaris-${queueForEventType(type)}`,
          } as never,
          {} as never
        );

        for (const refusal of [
          "queue_handler_missing",
          "queue_message_invalid",
          "queue_message_misrouted",
        ]) {
          expect(console.warn).not.toHaveBeenCalledWith(
            expect.objectContaining({ event: refusal })
          );
        }
        // a message with no handler is retried; one that reached its handler is acked
        expect(sent.retry).not.toHaveBeenCalled();
        expect(sent.ack).toHaveBeenCalledTimes(1);
      }
    );
  });

  describe("the tip of the activation series", () => {
    const activationNotice = (noticeId: string) =>
      message({
        attempt: 1,
        correlationId: "req-activation",
        event: { noticeId },
        eventId: noticeId.replace("-8a6b-", "-9a6b-"),
        idempotencyKey: outboxIdempotencyKey("activation.notice", noticeId),
        organizationId: "org_1",
        type: "activation.notice",
        version: 1,
      });
    /** Everything the tips need, the webhook's secret included. */
    const tipsConfigured = {
      ACTIVATION_EMAIL_FROM: "Polaris <dicas@example.invalid>",
      ACTIVATION_EMAILS_ENABLED: "true",
      ACTIVATION_SUPPRESSION_HMAC_SECRET: "s".repeat(40),
      AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/db" },
      BETTER_AUTH_BASE_URL: "https://app.example.invalid",
      BETTER_AUTH_SECRET: "b".repeat(40),
      BILLING_SUPPORT_EMAIL: "suporte@example.invalid",
      RESEND_API_KEY: "re_not_a_key",
      RESEND_WEBHOOK_SECRET: `whsec_${btoa("w".repeat(33))}`,
      UNSUBSCRIBE_TOKEN_SECRET: "u".repeat(40),
    };

    beforeEach(() => {
      mocks.createActivationNoticeStore.mockReturnValue({
        close: mocks.activationStoreClose,
      });
      mocks.activationStoreClose.mockResolvedValue(undefined);
      mocks.createActivationNoticeRecipientClient.mockReturnValue({
        close: mocks.activationRecipientsClose,
      });
      mocks.activationRecipientsClose.mockResolvedValue(undefined);
    });

    it("runs on the default queue with the billing role and the switch off, reads no address, acks and closes", async () => {
      mocks.handleActivationNotice.mockResolvedValue("skipped");
      const sent = activationNotice("0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a50");
      await worker.queue(
        { messages: [sent], queue: "polaris-default" } as never,
        configured as never
      );

      expect(mocks.createActivationNoticeStore).toHaveBeenCalledWith(
        "postgresql://billing.invalid/db"
      );
      const [dependencies, envelope] =
        mocks.handleActivationNotice.mock.calls[0] ?? [];
      expect(dependencies.switchedOn).toBe(false);
      expect(dependencies.email).toBeNull();
      expect(envelope).toMatchObject({ organizationId: "org_1" });
      expect(
        mocks.createActivationNoticeRecipientClient
      ).not.toHaveBeenCalled();
      expect(sent.ack).toHaveBeenCalledTimes(1);
      expect(mocks.activationStoreClose).toHaveBeenCalledTimes(1);
    });

    it("with the switch on and everything set, gives the consumer the e-mail configuration and opens the recipient connection", async () => {
      mocks.handleActivationNotice.mockResolvedValue("skipped");
      await worker.queue(
        {
          messages: [activationNotice("0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a51")],
          queue: "polaris-default",
        } as never,
        { ...configured, ...tipsConfigured } as never
      );

      const [dependencies] = mocks.handleActivationNotice.mock.calls[0] ?? [];
      expect(dependencies.switchedOn).toBe(true);
      expect(dependencies.email).not.toBeNull();
      expect(mocks.createActivationNoticeRecipientClient).toHaveBeenCalledTimes(
        1
      );
    });

    it("with the switch on and everything set but the webhook's secret, gives the consumer no e-mail and opens no recipient connection", async () => {
      mocks.handleActivationNotice.mockResolvedValue("skipped");
      await worker.queue(
        {
          messages: [activationNotice("0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a54")],
          queue: "polaris-default",
        } as never,
        {
          ...configured,
          ...tipsConfigured,
          RESEND_WEBHOOK_SECRET: undefined,
        } as never
      );

      const [dependencies] = mocks.handleActivationNotice.mock.calls[0] ?? [];
      expect(dependencies.switchedOn).toBe(true);
      expect(dependencies.email).toBeNull();
      expect(
        mocks.createActivationNoticeRecipientClient
      ).not.toHaveBeenCalled();
    });

    it("retries when the provider fails, and closes the connection", async () => {
      mocks.handleActivationNotice.mockRejectedValue(
        new Error("activation_notice_email_retry")
      );
      const sent = activationNotice("0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a52");
      await worker.queue(
        { messages: [sent], queue: "polaris-default" } as never,
        configured as never
      );

      expect(sent.retry).toHaveBeenCalledTimes(1);
      expect(sent.ack).not.toHaveBeenCalled();
      expect(mocks.activationStoreClose).toHaveBeenCalledTimes(1);
    });

    it("refuses as permanent, without a retry, where the billing role is not provisioned", async () => {
      const sent = activationNotice("0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a53");
      await worker.queue(
        { messages: [sent], queue: "polaris-default" } as never,
        {} as never
      );

      expect(mocks.handleActivationNotice).not.toHaveBeenCalled();
      expect(mocks.createActivationNoticeStore).not.toHaveBeenCalled();
      expect(sent.retry).not.toHaveBeenCalled();
      expect(sent.ack).toHaveBeenCalledTimes(1);
      expect(console.error).toHaveBeenCalledWith(
        expect.objectContaining({
          errorClass: "PermanentHandlerError",
          event: "queue_message_failed",
          eventType: "activation.notice",
          permanent: true,
        })
      );
    });
  });

  describe("the notice of a closure milestone", () => {
    const noticeEvent = {
      attempt: 1,
      correlationId: "req-3",
      event: { noticeId: "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a30" },
      eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a31",
      idempotencyKey:
        "organization.closure_notice:0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a30",
      organizationId: "org_1",
      type: "organization.closure_notice",
      version: 1,
    };

    it("runs on the default queue with the privacy role, acks and closes the connection", async () => {
      mocks.handleClosureNotice.mockResolvedValue(undefined);
      const sent = message(noticeEvent);
      await runQueue({ ...configured, ...privacy }, sent);

      expect(mocks.createPrivacyMaintenanceClient).toHaveBeenCalledWith(
        privacy.PRIVACY_HYPERDRIVE.connectionString
      );
      expect(mocks.handleClosureNotice).toHaveBeenCalledTimes(1);
      const [, envelope] = mocks.handleClosureNotice.mock.calls[0] ?? [];
      expect(envelope).toMatchObject({
        eventId: noticeEvent.eventId,
        organizationId: "org_1",
      });
      expect(sent.ack).toHaveBeenCalledTimes(1);
      expect(mocks.privacyClose).toHaveBeenCalledTimes(1);
    });

    it("gives the consumer the e-mail only when it is on, and closes the authentication role", async () => {
      mocks.handleClosureNotice.mockResolvedValue("not_configured");
      // fresh events: the ledger of the isolate already holds the ones above
      await runQueue(
        { ...configured, ...privacy },
        message({
          ...noticeEvent,
          event: { noticeId: "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a36" },
          eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a34",
          idempotencyKey:
            "organization.closure_notice:0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a36",
        })
      );
      const [off] = mocks.handleClosureNotice.mock.calls[0] ?? [];
      expect(off.email).toBeNull();
      expect(mocks.createClosureNoticeRecipientClient).not.toHaveBeenCalled();

      mocks.handleClosureNotice.mockResolvedValue("sent");
      await runQueue(
        {
          ...configured,
          ...privacy,
          AUTH_EMAIL_FROM: "Polaris <avisos@example.invalid>",
          AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/db" },
          BETTER_AUTH_BASE_URL: "https://app.example.invalid",
          CLOSURE_NOTICE_EMAIL_ENABLED: "true",
          RESEND_API_KEY: "re_not_a_key",
        },
        message({
          ...noticeEvent,
          event: { noticeId: "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a37" },
          eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a35",
          idempotencyKey:
            "organization.closure_notice:0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a37",
        })
      );
      const [on] = mocks.handleClosureNotice.mock.calls[1] ?? [];
      expect(on.email?.config.appOrigin).toBe("https://app.example.invalid");
      expect(mocks.createClosureNoticeRecipientClient).toHaveBeenCalledWith(
        "postgresql://auth.invalid/db"
      );
      expect(mocks.recipientsClose).toHaveBeenCalledTimes(1);
    });

    it("acks without running where the privacy role is not provisioned", async () => {
      const sent = message({
        ...noticeEvent,
        event: { noticeId: "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a32" },
        eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a33",
        idempotencyKey:
          "organization.closure_notice:0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a32",
      });
      await runQueue(configured, sent);

      expect(mocks.handleClosureNotice).not.toHaveBeenCalled();
      expect(sent.ack).toHaveBeenCalledTimes(1);
    });
  });

  describe("the billing notice", () => {
    const billingNotice = (noticeId: string, eventId: string) => ({
      attempt: 1,
      correlationId: "req-4",
      event: { noticeId },
      eventId,
      idempotencyKey: `billing.notice:${noticeId}`,
      organizationId: "org_1",
      type: "billing.notice",
      version: 1,
    });

    beforeEach(() => {
      mocks.createBillingStore.mockReturnValue({ close: mocks.billingClose });
      mocks.billingClose.mockResolvedValue(undefined);
      mocks.createBillingNoticeRecipientClient.mockReturnValue({
        close: mocks.billingRecipientsClose,
      });
      mocks.billingRecipientsClose.mockResolvedValue(undefined);
    });

    it("runs on the default queue with the billing role, the e-mail off by default, acks and closes", async () => {
      mocks.handleBillingNotice.mockResolvedValue("skipped");
      const sent = message(
        billingNotice(
          "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a40",
          "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a41"
        )
      );
      await runQueue(configured, sent);

      expect(mocks.createBillingStore).toHaveBeenCalledWith(
        "postgresql://billing.invalid/db"
      );
      expect(mocks.handleBillingNotice).toHaveBeenCalledTimes(1);
      const [dependencies, envelope] =
        mocks.handleBillingNotice.mock.calls[0] ?? [];
      expect(dependencies.billingEmail).toBeNull();
      expect(envelope).toMatchObject({
        eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a41",
        organizationId: "org_1",
      });
      expect(mocks.createBillingNoticeRecipientClient).not.toHaveBeenCalled();
      expect(sent.ack).toHaveBeenCalledTimes(1);
      expect(mocks.billingClose).toHaveBeenCalledTimes(1);
    });

    it("gives the consumer the billing e-mail with its switch and the authentication role, and closes both", async () => {
      mocks.handleBillingNotice.mockResolvedValue("sent");
      await runQueue(
        { ...configured, ...billingEmailOn },
        message(
          billingNotice(
            "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a42",
            "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a43"
          )
        )
      );
      const [dependencies] = mocks.handleBillingNotice.mock.calls[0] ?? [];
      expect(dependencies.billingEmail?.appOrigin).toBe(
        "https://app.example.invalid"
      );
      expect(mocks.createBillingNoticeRecipientClient).toHaveBeenCalledWith(
        "postgresql://auth.invalid/db"
      );
      expect(mocks.billingRecipientsClose).toHaveBeenCalledTimes(1);
      expect(mocks.billingClose).toHaveBeenCalledTimes(1);
    });

    it("retries when the provider fails, and closes the connections", async () => {
      mocks.handleBillingNotice.mockRejectedValue(
        new Error("billing_notice_email_retry")
      );
      const sent = message(
        billingNotice(
          "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a44",
          "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a45"
        )
      );
      await runQueue({ ...configured, ...billingEmailOn }, sent);

      expect(sent.retry).toHaveBeenCalledTimes(1);
      expect(sent.ack).not.toHaveBeenCalled();
      expect(mocks.billingRecipientsClose).toHaveBeenCalledTimes(1);
      expect(mocks.billingClose).toHaveBeenCalledTimes(1);
    });

    it("acks without running where the billing role is not provisioned", async () => {
      const sent = message(
        billingNotice(
          "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a46",
          "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a47"
        )
      );
      await runQueue({ MEDIA_BUCKET: {} }, sent);

      expect(mocks.handleBillingNotice).not.toHaveBeenCalled();
      expect(mocks.createBillingStore).not.toHaveBeenCalled();
      expect(sent.ack).toHaveBeenCalledTimes(1);
    });
  });

  describe("the renewal cancellation of a closure", () => {
    const renewalEvent = {
      attempt: 1,
      correlationId: "req-2",
      event: { requestedAt: 1_792_457_258_261 },
      eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2d",
      idempotencyKey: "billing.renewal_cancel_requested:1792457258261",
      organizationId: "org_1",
      type: "billing.renewal_cancel_requested",
      version: 1,
    };

    function runCritical(env: Record<string, unknown>, sent: unknown) {
      return worker.queue(
        { messages: [sent], queue: "polaris-critical" } as never,
        env as never
      );
    }

    beforeEach(() => {
      mocks.createBillingStore.mockReturnValue({ close: mocks.billingClose });
      mocks.billingClose.mockResolvedValue(undefined);
    });

    it("runs on the critical queue with the billing role and acks", async () => {
      mocks.handleRenewalCancelRequested.mockResolvedValue("cancelled");
      const sent = message(renewalEvent);
      await runCritical(configured, sent);

      expect(mocks.createBillingStore).toHaveBeenCalledWith(
        "postgresql://billing.invalid/db"
      );
      expect(mocks.handleRenewalCancelRequested).toHaveBeenCalledTimes(1);
      const [dependencies, envelope] =
        mocks.handleRenewalCancelRequested.mock.calls[0] ?? [];
      expect(envelope).toMatchObject({
        eventId: renewalEvent.eventId,
        organizationId: "org_1",
      });
      // Polaris cancels through Asaas and, since its outbound port (cobrança PR 6), Woovi
      expect(dependencies.handles("asaas")).toBe(true);
      expect(dependencies.handles("woovi")).toBe(true);
      expect(dependencies.handles("stripe")).toBe(false);
      expect(sent.ack).toHaveBeenCalledTimes(1);
      expect(mocks.billingClose).toHaveBeenCalledTimes(1);
    });

    it("retries when the provider fails, and closes the connection", async () => {
      mocks.handleRenewalCancelRequested.mockRejectedValue(
        Object.assign(new Error("provider_unavailable"), {
          code: "provider_unavailable",
        })
      );
      const sent = message({
        ...renewalEvent,
        event: { requestedAt: 1_792_457_258_262 },
        eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2e",
        idempotencyKey: "billing.renewal_cancel_requested:1792457258262",
      });
      await runCritical(configured, sent);

      expect(sent.retry).toHaveBeenCalledTimes(1);
      expect(sent.ack).not.toHaveBeenCalled();
      expect(mocks.billingClose).toHaveBeenCalledTimes(1);
    });

    it("acks without running where billing is not provisioned (no subscription to cancel)", async () => {
      const sent = message({
        ...renewalEvent,
        event: { requestedAt: 1_792_457_258_263 },
        eventId: "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2f",
        idempotencyKey: "billing.renewal_cancel_requested:1792457258263",
      });
      await runCritical({}, sent);

      expect(mocks.handleRenewalCancelRequested).not.toHaveBeenCalled();
      expect(sent.ack).toHaveBeenCalledTimes(1);
    });
  });

  describe("the dead-letter queue", () => {
    const outbox = {
      OUTBOX_HYPERDRIVE: { connectionString: "postgresql://outbox.invalid/db" },
    };

    function runDlq(env: Record<string, unknown>, ...sent: unknown[]) {
      return worker.queue(
        { messages: sent, queue: "polaris-dlq" } as never,
        env as never
      );
    }

    it("records the message through the outbox client, closes it, and never runs the normal consumer", async () => {
      const recordDeadLetter = vi.fn().mockResolvedValue(undefined);
      mocks.createOutboxClient.mockReturnValue({
        close: mocks.outboxClose.mockResolvedValue(undefined),
        recordDeadLetter,
      });
      const sent = message(exportEvent);

      await runDlq({ ...configured, ...privacy, ...outbox }, sent);

      expect(mocks.createOutboxClient).toHaveBeenCalledWith(
        outbox.OUTBOX_HYPERDRIVE.connectionString
      );
      expect(recordDeadLetter).toHaveBeenCalledOnce();
      expect(recordDeadLetter).toHaveBeenCalledWith({
        cause: "retries_exhausted",
        event: { id: exportEvent.eventId, organizationId: "org_1" },
        reference: exportEvent.eventId,
        subject: "data_export.requested",
      });
      expect(sent.ack).toHaveBeenCalledOnce();
      expect(mocks.outboxClose).toHaveBeenCalledOnce();
      // the consumer of the normal queues did not see it
      expect(mocks.runDataExports).not.toHaveBeenCalled();
      expect(console.warn).not.toHaveBeenCalledWith(
        expect.objectContaining({ event: "queue_ledger_in_memory" })
      );
    });

    it("retries an hour later, and warns, without the outbox role", async () => {
      const sent = message(exportEvent);

      await runDlq({ ...configured, ...privacy }, sent);

      expect(mocks.createOutboxClient).not.toHaveBeenCalled();
      expect(sent.retry).toHaveBeenCalledOnce();
      expect(sent.retry).toHaveBeenCalledWith({ delaySeconds: 3600 });
      expect(sent.ack).not.toHaveBeenCalled();
      expect(console.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          event: "dead_letter_not_recorded_unconfigured",
        })
      );
    });

    it("also takes the queue of an environment suffix", async () => {
      const sent = message(exportEvent);
      await worker.queue(
        { messages: [sent], queue: "polaris-dlq-staging" } as never,
        {} as never
      );
      expect(sent.retry).toHaveBeenCalledWith({ delaySeconds: 3600 });
    });

    it("gives the normal consumer the dead-letter producer only with the outbox role (the in-memory ledger could not record what lands there)", async () => {
      const send = vi.fn().mockResolvedValue(undefined);
      const QUEUE_DLQ = { send };
      const refused = message({ junk: true });

      // in-memory ledger: the message is dropped with a warning, nothing is sent
      await runQueue({ QUEUE_DLQ }, refused);
      expect(send).not.toHaveBeenCalled();
      expect(refused.ack).toHaveBeenCalledOnce();
      expect(console.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          event: "queue_dead_letter_not_configured",
          messageId: "m",
        })
      );

      // durable ledger
      mocks.createOutboxClient.mockReturnValue({
        close: mocks.outboxClose.mockResolvedValue(undefined),
      });
      const again = message({ junk: true });
      await runQueue({ ...outbox, QUEUE_DLQ }, again);
      expect(send).toHaveBeenCalledOnce();
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ cause: "invalid_envelope" }),
        { contentType: "json" }
      );
      expect(again.ack).toHaveBeenCalledOnce();
      expect(mocks.outboxClose).toHaveBeenCalledOnce();
    });

    it("acks a refused message and warns where the dead-letter queue is not bound", async () => {
      const refused = message({ junk: true });
      await runQueue({}, refused);
      expect(refused.ack).toHaveBeenCalledOnce();
      expect(console.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          event: "queue_dead_letter_not_configured",
          messageId: "m",
        })
      );
    });
  });

  describe("the processing ledger", () => {
    const outbox = {
      OUTBOX_HYPERDRIVE: { connectionString: "postgresql://outbox.invalid/db" },
    };
    const exportId = "0199a1b2-c3d4-7e5f-8a6b-cccccccccccc";
    const body = {
      ...exportEvent,
      event: { exportId },
      idempotencyKey: `data_export.requested:${exportId}`,
    };

    it("is the durable one, and its connection is closed after the batch, when the outbox role is bound", async () => {
      const store = {
        claimProcessing: vi
          .fn()
          .mockResolvedValue({ result: "claimed", token: "t" }),
        close: mocks.outboxClose.mockResolvedValue(undefined),
        completeProcessing: vi.fn().mockResolvedValue(undefined),
        releaseProcessing: vi.fn().mockResolvedValue(undefined),
      };
      mocks.createOutboxClient.mockReturnValue(store);
      const sent = message(body);

      await runQueue({ ...configured, ...privacy, ...outbox }, sent);

      expect(mocks.createOutboxClient).toHaveBeenCalledWith(
        outbox.OUTBOX_HYPERDRIVE.connectionString
      );
      expect(store.claimProcessing).toHaveBeenCalledWith(
        expect.objectContaining({
          attempt: 1,
          eventId: body.eventId,
          idempotencyKey: body.idempotencyKey,
        }),
        960
      );
      expect(store.completeProcessing).toHaveBeenCalledOnce();
      expect(mocks.runDataExports).toHaveBeenCalledOnce();
      expect(sent.ack).toHaveBeenCalledOnce();
      expect(mocks.outboxClose).toHaveBeenCalledOnce();
    });

    it("closes the connection and leaves the message to retry when the durable ledger is down", async () => {
      mocks.createOutboxClient.mockReturnValue({
        claimProcessing: vi.fn().mockRejectedValue(new Error("down")),
        close: mocks.outboxClose.mockResolvedValue(undefined),
        completeProcessing: vi.fn(),
        releaseProcessing: vi.fn(),
      });
      const sent = message(body);

      await runQueue({ ...configured, ...privacy, ...outbox }, sent);

      expect(mocks.runDataExports).not.toHaveBeenCalled();
      expect(sent.retry).toHaveBeenCalledOnce();
      expect(mocks.outboxClose).toHaveBeenCalledOnce();
    });

    it("is in memory, with no outbox connection, when the outbox role is not bound", async () => {
      const memoryId = "0199a1b2-c3d4-7e5f-8a6b-dddddddddddd";
      const first = message({
        ...body,
        event: { exportId: memoryId },
        idempotencyKey: `data_export.requested:${memoryId}`,
      });
      const duplicate = message(first.body);

      await runQueue({ ...configured, ...privacy }, first, duplicate);

      expect(mocks.createOutboxClient).not.toHaveBeenCalled();
      // the in-memory ledger still absorbs the duplicate
      expect(mocks.runDataExports).toHaveBeenCalledOnce();
      expect(first.ack).toHaveBeenCalledOnce();
      expect(duplicate.ack).toHaveBeenCalledOnce();
    });
  });
});

describe("the static assets", () => {
  const html = () =>
    new Response("<html></html>", { headers: { "Content-Type": "text/html" } });
  const request = (path: string) => new Request(`https://app.example${path}`);

  it("answers /assets/* through the assets: a chunk that is not there is a 404, not the shell", async () => {
    const assets = { fetch: vi.fn(() => Promise.resolve(html())) };
    const response = await worker.fetch(
      request("/assets/gone-ZZZZ.js") as never,
      { ASSETS: assets } as never,
      {} as ExecutionContext
    );
    expect(response.status).toBe(404);
    expect(assets.fetch).toHaveBeenCalledTimes(1);
    expect(app.fetch).not.toHaveBeenCalled();
  });

  it("leaves every other path to the application", async () => {
    const assets = { fetch: vi.fn() };
    vi.mocked(app.fetch).mockResolvedValueOnce(new Response("ok"));
    await worker.fetch(
      request("/rpc/sale/confirm") as never,
      { ASSETS: assets } as never,
      {} as ExecutionContext
    );
    expect(app.fetch).toHaveBeenCalledTimes(1);
    expect(assets.fetch).not.toHaveBeenCalled();
  });

  it("is declared in wrangler.jsonc: the binding, and the Worker first for /assets/*", () => {
    for (const [name, block] of wranglerBlocks(
      readWranglerConfig(webWrangler)
    )) {
      if (block.assets === undefined && name !== "top level") {
        continue;
      }
      expect(block.assets?.binding).toBe("ASSETS");
      expect(block.assets?.run_worker_first).toContain("/assets/*");
    }
  });
});

interface WranglerBlock {
  assets?: { binding?: string; run_worker_first?: string[] | boolean };
  triggers?: { crons?: string[] };
  workflows?: unknown[];
}

interface WranglerConfig extends WranglerBlock {
  env?: Record<string, WranglerBlock>;
}

const webWrangler = new URL("../wrangler.jsonc", import.meta.url);
const appsDirectory = new URL("../../", import.meta.url);

const readWranglerConfig = (url: URL) =>
  parseWranglerConfig(readFileSync(url, "utf8")) as WranglerConfig;

const wranglerBlocks = (config: WranglerConfig): [string, WranglerBlock][] => [
  ["top level", config],
  ...Object.entries(config.env ?? {}),
];

const otherWranglerWorkers = (excluded: string[]) =>
  readdirSync(appsDirectory)
    .filter((name) => !excluded.includes(name))
    .filter((name) =>
      existsSync(new URL(`${name}/wrangler.jsonc`, appsDirectory))
    )
    .map((name) => ({
      blocks: wranglerBlocks(
        readWranglerConfig(new URL(`${name}/wrangler.jsonc`, appsDirectory))
      ),
      name,
    }));

describe("the cron triggers", () => {
  const declaredCrons = () =>
    readWranglerConfig(webWrangler).triggers?.crons ?? [];

  it("declare exactly the crons of the scheduler's lanes: one tick per lane, not one trigger per job", () => {
    expect(declaredCrons().sort()).toEqual(
      SCHEDULER_LANES.map((lane) => lane.cron).sort()
    );
  });

  it("stay within the five Cron Triggers of the Workers Free plan, across every Worker of the account", () => {
    const others = otherWranglerWorkers(["web"])
      .filter(({ blocks }) =>
        blocks.some(([, block]) => block.triggers?.crons !== undefined)
      )
      .map(({ name }) => name);
    expect(others).toEqual([]);
    expect(declaredCrons().length).toBeLessThanOrEqual(5);
  });
});

describe("Cloudflare Workflows", () => {
  it("are not bound by any Worker: on the Free plan a step gets 10 ms of CPU, less than the queue consumer (ADR 0088)", () => {
    const withWorkflows = otherWranglerWorkers([])
      .filter(({ blocks }) =>
        blocks.some(([, block]) => block.workflows !== undefined)
      )
      .map(({ name }) => name);
    expect(withWorkflows).toEqual([]);
  });
});

describe("the scheduler tick", () => {
  const outbox = {
    OUTBOX_HYPERDRIVE: { connectionString: "postgresql://outbox.invalid/db" },
  };
  const everything = {
    ...configured,
    ...outbox,
    AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/db" },
    PRIVACY_HYPERDRIVE: { connectionString: "postgresql://privacy.invalid/db" },
  };
  let state: ReturnType<typeof schedulerState>;

  const tick = (cron: string | undefined, env: Record<string, unknown>) =>
    worker.scheduled(
      (cron === undefined ? {} : { cron }) as ScheduledController,
      env as never
    );

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.runRefundSafetyNet.mockResolvedValue(quietRefundNet);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    state = schedulerState();
    mocks.createOutboxClient.mockReturnValue({
      ...state,
      close: mocks.outboxClose.mockResolvedValue(undefined),
      expireProcessing: vi.fn().mockResolvedValue(0),
      recordExhaustedOutboxEvents: vi.fn().mockResolvedValue(0),
    });
    mocks.createMediaCleanupClient.mockReturnValue({ close: mocks.mediaClose });
    mocks.mediaClose.mockResolvedValue(undefined);
    mocks.createBillingStore.mockReturnValue({ close: mocks.billingClose });
    mocks.billingClose.mockResolvedValue(undefined);
    mocks.createAuthLoginLockMaintenanceClient.mockReturnValue({
      close: mocks.loginLockClose.mockResolvedValue(undefined),
      expire: mocks.loginLockExpire.mockResolvedValue(0),
    });
    mocks.createAuthUnverifiedUserMaintenanceClient.mockReturnValue({
      close: mocks.unverifiedUserClose.mockResolvedValue(undefined),
      purge: mocks.unverifiedUserPurge.mockResolvedValue(0),
    });
    mocks.reconcileStagedMedia.mockResolvedValue({});
    mocks.reconcileRemovedMedia.mockResolvedValue({});
    mocks.runBillingMaintenance.mockResolvedValue({});
    mocks.createPrivacyMaintenanceClient.mockReturnValue({
      close: mocks.privacyClose,
    });
    mocks.privacyClose.mockResolvedValue(undefined);
    mocks.runPrivacyMaintenance.mockResolvedValue({});
    mocks.runDataExports.mockResolvedValue({});
    mocks.dispatchOutbox.mockResolvedValue({ claimed: 0 });
  });

  it("takes the lease of each maintenance job with its cadence, runs it and records the success", async () => {
    await tick("17 * * * *", everything);

    expect(state.claimScheduledJob.mock.calls).toEqual([
      ["media.maintenance", 3600, 960],
      ["billing.maintenance", 3600, 960],
      ["privacy.maintenance", 3600, 960],
      ["auth.login_lock_expiry", 3600, 960],
      ["auth.unverified_user_purge", 3600, 960],
    ]);
    expect(state.completeScheduledJob.mock.calls).toEqual([
      ["media.maintenance", "lease-token"],
      ["billing.maintenance", "lease-token"],
      ["privacy.maintenance", "lease-token"],
      ["auth.login_lock_expiry", "lease-token"],
      ["auth.unverified_user_purge", "lease-token"],
    ]);
    expect(state.releaseScheduledJob).not.toHaveBeenCalled();
    // one connection for the whole tick, closed once
    expect(mocks.createOutboxClient).toHaveBeenCalledOnce();
    expect(mocks.outboxClose).toHaveBeenCalledOnce();
  });

  it("runs only the dispatcher on the dispatcher's cron, on the connection that holds the lease", async () => {
    await tick("19 * * * *", everything);

    expect(state.claimScheduledJob.mock.calls).toEqual([
      ["outbox.dispatch", 3600, 960],
    ]);
    expect(mocks.createOutboxClient).toHaveBeenCalledOnce();
    expect(mocks.dispatchOutbox).toHaveBeenCalledWith(
      expect.objectContaining({
        store: expect.objectContaining({
          claimScheduledJob: state.claimScheduledJob,
        }),
      })
    );
    expect(state.completeScheduledJob).toHaveBeenCalledWith(
      "outbox.dispatch",
      "lease-token"
    );
    expect(mocks.reconcileStagedMedia).not.toHaveBeenCalled();
  });

  it("expires the sign-in lock rows through the authentication role and closes the connection", async () => {
    mocks.loginLockExpire.mockResolvedValue(3);

    await tick("17 * * * *", everything);

    expect(mocks.createAuthLoginLockMaintenanceClient).toHaveBeenCalledWith(
      "postgresql://auth.invalid/db"
    );
    expect(mocks.loginLockExpire).toHaveBeenCalledOnce();
    expect(mocks.loginLockClose).toHaveBeenCalledOnce();
    expect(state.completeScheduledJob).toHaveBeenCalledWith(
      "auth.login_lock_expiry",
      "lease-token"
    );
  });

  it("leaves the window of the sign-in lock expiry open without the authentication role, and fails the cron when the expiry fails", async () => {
    await tick("17 * * * *", { ...everything, AUTH_HYPERDRIVE: undefined });

    expect(mocks.createAuthLoginLockMaintenanceClient).not.toHaveBeenCalled();
    expect(state.releaseScheduledJob).toHaveBeenCalledWith(
      "auth.login_lock_expiry",
      "lease-token",
      "skipped"
    );

    mocks.loginLockExpire.mockRejectedValue(new Error("expire_failed"));
    await expect(tick("17 * * * *", everything)).rejects.toThrow(
      "expire_failed"
    );
    expect(state.releaseScheduledJob).toHaveBeenCalledWith(
      "auth.login_lock_expiry",
      "lease-token",
      "failed"
    );
    expect(mocks.loginLockClose).toHaveBeenCalled();
  });

  it("purges the unverified users through the authentication role, with a limit per run, and closes the connection", async () => {
    mocks.unverifiedUserPurge.mockResolvedValue(4);

    await tick("17 * * * *", everything);

    expect(
      mocks.createAuthUnverifiedUserMaintenanceClient
    ).toHaveBeenCalledWith("postgresql://auth.invalid/db");
    expect(mocks.unverifiedUserPurge).toHaveBeenCalledExactlyOnceWith(200);
    expect(mocks.unverifiedUserClose).toHaveBeenCalledOnce();
    expect(state.completeScheduledJob).toHaveBeenCalledWith(
      "auth.unverified_user_purge",
      "lease-token"
    );
  });

  it("calls the purge of the unverified again while a batch comes back full, and stops at the cap of batches", async () => {
    mocks.unverifiedUserPurge
      .mockResolvedValueOnce(200)
      .mockResolvedValueOnce(200)
      .mockResolvedValueOnce(7);
    await tick("17 * * * *", everything);
    expect(mocks.unverifiedUserPurge).toHaveBeenCalledTimes(3);

    mocks.unverifiedUserPurge.mockReset().mockResolvedValue(200);
    await tick("17 * * * *", { ...everything });
    expect(mocks.unverifiedUserPurge).toHaveBeenCalledTimes(5);
  });

  it("leaves the window of the purge of the unverified open without the authentication role, and fails the cron when the purge fails", async () => {
    await tick("17 * * * *", { ...everything, AUTH_HYPERDRIVE: undefined });

    expect(
      mocks.createAuthUnverifiedUserMaintenanceClient
    ).not.toHaveBeenCalled();
    expect(state.releaseScheduledJob).toHaveBeenCalledWith(
      "auth.unverified_user_purge",
      "lease-token",
      "skipped"
    );

    mocks.unverifiedUserPurge.mockRejectedValue(new Error("purge_failed"));
    await expect(tick("17 * * * *", everything)).rejects.toThrow(
      "purge_failed"
    );
    expect(state.releaseScheduledJob).toHaveBeenCalledWith(
      "auth.unverified_user_purge",
      "lease-token",
      "failed"
    );
    expect(mocks.unverifiedUserClose).toHaveBeenCalled();
  });

  it("does not run a job that is not due or whose lease is held, and does not fail the cron", async () => {
    state.claimScheduledJob
      .mockResolvedValueOnce({ result: "not_due" })
      .mockResolvedValueOnce({ result: "busy" });

    await expect(tick("17 * * * *", everything)).resolves.toBeUndefined();

    expect(mocks.reconcileStagedMedia).not.toHaveBeenCalled();
    expect(mocks.runBillingMaintenance).not.toHaveBeenCalled();
    expect(mocks.runPrivacyMaintenance).toHaveBeenCalledOnce();
  });

  it("gives the lease back as failed, leaves the window open and fails the cron when a job fails", async () => {
    mocks.runBillingMaintenance.mockRejectedValue(
      new Error("billing_maintenance_incomplete")
    );

    await expect(tick("17 * * * *", everything)).rejects.toThrow(
      "billing_maintenance_incomplete"
    );

    expect(state.releaseScheduledJob).toHaveBeenCalledWith(
      "billing.maintenance",
      "lease-token",
      "failed"
    );
    expect(state.completeScheduledJob).toHaveBeenCalledWith(
      "media.maintenance",
      "lease-token"
    );
    expect(state.completeScheduledJob).toHaveBeenCalledWith(
      "privacy.maintenance",
      "lease-token"
    );
  });

  it("does not cover the window of a job whose role is not provisioned yet", async () => {
    await tick("17 * * * *", {
      ...outbox,
      MEDIA_BUCKET: {},
      MEDIA_CLEANUP_HYPERDRIVE: configured.MEDIA_CLEANUP_HYPERDRIVE,
    });

    expect(state.releaseScheduledJob).toHaveBeenCalledWith(
      "billing.maintenance",
      "lease-token",
      "skipped"
    );
    expect(state.releaseScheduledJob).toHaveBeenCalledWith(
      "privacy.maintenance",
      "lease-token",
      "skipped"
    );
    expect(state.completeScheduledJob).not.toHaveBeenCalledWith(
      "billing.maintenance",
      expect.anything()
    );
  });

  it("runs nothing when the lease cannot be asked for, and fails the cron", async () => {
    state.claimScheduledJob.mockRejectedValue(new Error("connection refused"));

    await expect(tick("19 * * * *", everything)).rejects.toThrow(
      "connection refused"
    );
    expect(mocks.dispatchOutbox).not.toHaveBeenCalled();
    expect(mocks.outboxClose).toHaveBeenCalledOnce();
  });

  it("runs the maintenance on an expression it does not declare, and says so", async () => {
    await tick("*/5 * * * *", everything);

    expect(console.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "scheduler_unknown_cron" })
    );
    expect(mocks.runBillingMaintenance).toHaveBeenCalledOnce();
    expect(mocks.dispatchOutbox).not.toHaveBeenCalled();
  });

  it("does without the scheduler's state where the outbox role is not provisioned: every job, every tick", async () => {
    await tick("17 * * * *", { ...configured });
    await tick("17 * * * *", { ...configured });

    expect(mocks.createOutboxClient).not.toHaveBeenCalled();
    expect(mocks.runBillingMaintenance).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "scheduler_state_unavailable",
        lane: "maintenance",
      })
    );
  });
});

describe("the log environment on every entry of the Worker", () => {
  function labelled(): unknown {
    logger.info("probe");
    const [event] = vi.mocked(console.info).mock.calls.at(-1) ?? [];
    return (event as Record<string, unknown>).environment;
  }

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
  });

  it("takes it from the bindings of a request", async () => {
    vi.mocked(app.fetch).mockResolvedValueOnce(new Response("ok"));

    await worker.fetch(
      new Request("https://app.example/") as never,
      { POLARIS_ENVIRONMENT: "staging" } as never,
      {} as ExecutionContext
    );

    expect(labelled()).toBe("staging");
  });

  it("takes it from the bindings of a queue batch", async () => {
    await worker.queue(
      { messages: [], queue: "polaris-default" } as never,
      { POLARIS_ENVIRONMENT: "production" } as never
    );

    expect(labelled()).toBe("production");
  });
});
