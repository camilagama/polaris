import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PLAN_REFUSED_REASON, type RuntimeSnapshot } from "./offline-runtime";
import {
  SyncStatusMenuLineView,
  SyncStatusView,
  syncStatusLabel,
} from "./sync-status";

const WARNING_CLASS = /(?:bg|text|border)-warning/;
const MUTED_TEXT = /class="[^"]*text-muted-foreground/;

const snapshot = (
  overrides: Partial<RuntimeSnapshot> = {}
): RuntimeSnapshot => ({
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
  ...overrides,
});

describe("the chip when the plan does not include offline", () => {
  it("is neutral: no warning color, muted text, no icon (it has no color to go with) and a status", () => {
    const html = renderToStaticMarkup(<SyncStatusView snapshot={snapshot()} />);
    expect(html).toContain('data-tone="plan"');
    expect(html).toContain("Só com conexão");
    expect(html).toContain("Vender sem conexão faz parte do plano Pro");
    expect(html).not.toContain("<svg");
    expect(html).toContain('role="status"');
    expect(html).toMatch(MUTED_TEXT);
    expect(html).not.toMatch(WARNING_CLASS);
  });

  it("draws no line at the top of Mais: the plan card at its foot already says what the Pro brings", () => {
    expect(
      renderToStaticMarkup(<SyncStatusMenuLineView snapshot={snapshot()} />)
    ).toBe("");
  });

  it("keeps the amber chip and the line when the cause is the device, which a person can try to fix", () => {
    const device = snapshot({ reason: "queue_open_failed" });
    expect(syncStatusLabel(device).tone).toBe("offline");
    expect(renderToStaticMarkup(<SyncStatusView snapshot={device} />)).toMatch(
      WARNING_CLASS
    );
    expect(
      renderToStaticMarkup(<SyncStatusMenuLineView snapshot={device} />)
    ).toContain("Este aparelho só funciona com conexão");
  });

  it("does not look like the network fell: that chip keeps its tone and its cloud", () => {
    const fell = syncStatusLabel(
      snapshot({ online: false, phase: "ready", reason: null })
    );
    expect(fell).toMatchObject({ short: "Offline", tone: "offline" });
    expect(fell.short).not.toBe(syncStatusLabel(snapshot()).short);
  });
});
