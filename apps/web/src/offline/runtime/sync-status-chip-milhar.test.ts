import { describe, expect, it } from "vitest";
import type { RuntimeSnapshot } from "./offline-runtime";
import { syncStatusLabel } from "./sync-status";

function ready(overrides: Partial<RuntimeSnapshot> = {}): RuntimeSnapshot {
  return {
    bootstrapped: true,
    counts: { pending: 0, rejected: 0, sending: 0 },
    dataVersion: 0,
    expiredWhileOpen: false,
    lastSyncAt: null,
    leaseExpiresAt: null,
    legalAcceptanceRequired: false,
    online: true,
    organizationClosed: false,
    phase: "ready",
    reason: null,
    renewalRefused: false,
    sessionRefused: false,
    syncing: false,
    ...overrides,
  };
}

const STATES = [
  {
    name: "atenção",
    short: (shown: string) => `Atenção: ${shown}`,
    snapshot: (count: number) =>
      ready({ counts: { pending: 0, rejected: count, sending: 0 } }),
  },
  {
    name: "sem conexão",
    short: (shown: string) => `Offline · ${shown}`,
    snapshot: (count: number) =>
      ready({
        counts: { pending: count, rejected: 0, sending: 0 },
        online: false,
      }),
  },
  {
    name: "enviando",
    short: (shown: string) => `Enviando ${shown}`,
    snapshot: (count: number) =>
      ready({
        counts: { pending: 0, rejected: 0, sending: count },
        syncing: true,
      }),
  },
  {
    name: "servidor ocupado",
    short: (shown: string) => `Ocupado · ${shown}`,
    snapshot: (count: number) =>
      ready({
        counts: { pending: count, rejected: 0, sending: 0 },
        reason: "server_busy",
      }),
  },
] as const;

describe("the short chip writes the count with the thousands point", () => {
  it.each(STATES)("$name: 1.200", ({ snapshot, short }) => {
    expect(syncStatusLabel(snapshot(1200)).short).toBe(short("1.200"));
  });

  it.each(STATES)(
    "$name: 999 stays without the point",
    ({ snapshot, short }) => {
      expect(syncStatusLabel(snapshot(999)).short).toBe(short("999"));
    }
  );

  it("the sentence starts with the chip in the attention and sending states", () => {
    for (const state of [STATES[0], STATES[2]]) {
      const label = syncStatusLabel(state.snapshot(1200));
      expect(label.text.startsWith(label.short)).toBe(true);
    }
  });
});
