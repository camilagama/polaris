import { describe, expect, it } from "vitest";
import { RECOGNIZING_PLAN_TEXT } from "./devices-model";
import { PLAN_REFUSED_REASON, type RuntimeSnapshot } from "./offline-runtime";
import { syncStatusLabel } from "./sync-status";

const planRefused: RuntimeSnapshot = {
  bootstrapped: true,
  counts: { pending: 0, rejected: 0, sending: 0 },
  dataVersion: 0,
  expiredWhileOpen: false,
  lastSyncAt: null,
  leaseExpiresAt: null,
  legalAcceptanceRequired: false,
  online: true,
  organizationClosed: false,
  phase: "unavailable",
  reason: PLAN_REFUSED_REASON,
  renewalRefused: false,
  sessionRefused: false,
  syncing: false,
};

describe("the status text when the plan refuses use without a connection", () => {
  it("is the sentence of the devices model and the sentence shown today", () => {
    const { text } = syncStatusLabel(planRefused);
    expect(text).toBe(RECOGNIZING_PLAN_TEXT);
    expect(text).toBe("Usar sem conexão faz parte do plano Pro.");
  });
});
