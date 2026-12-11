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
    expect(html).toContain("Usar sem conexão faz parte do plano Pro.");
    expect(html).not.toContain("Este aparelho só funciona com conexão");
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

  it("is as neutral and as short when the cause is the device, and its line stays in Mais, with the cloud", () => {
    const device = snapshot({ reason: "queue_open_failed" });
    expect(syncStatusLabel(device).tone).toBe("device");
    const chip = renderToStaticMarkup(<SyncStatusView snapshot={device} />);
    expect(chip).toContain("Só com conexão");
    expect(chip).toContain("Este aparelho só funciona com conexão");
    expect(chip).not.toContain("Usar sem conexão");
    expect(chip).toMatch(MUTED_TEXT);
    expect(chip).not.toMatch(WARNING_CLASS);
    expect(chip).not.toContain("<svg");
    const line = renderToStaticMarkup(
      <SyncStatusMenuLineView snapshot={device} />
    );
    expect(line).toContain("Este aparelho só funciona com conexão");
    expect(line).not.toContain("Usar sem conexão");
    expect(line).toContain("<svg");
  });

  it("does not look like the network fell: that chip keeps its tone and its cloud", () => {
    const fell = syncStatusLabel(
      snapshot({ online: false, phase: "ready", reason: null })
    );
    expect(fell).toMatchObject({ short: "Offline", tone: "offline" });
    expect(fell.short).not.toBe(syncStatusLabel(snapshot()).short);
  });
});

describe("the chip of a store that is only starting", () => {
  it("says it is preparing while a store that was never refused starts", () => {
    expect(
      syncStatusLabel(snapshot({ phase: "starting", reason: null }))
    ).toMatchObject({ short: "Preparando", tone: "busy" });
  });

  it("says the plan, not that it is preparing, once the plan refusal is known", () => {
    expect(syncStatusLabel(snapshot({ phase: "unavailable" }))).toMatchObject({
      short: "Só com conexão",
      text: "Usar sem conexão faz parte do plano Pro.",
      tone: "plan",
    });
  });
});
