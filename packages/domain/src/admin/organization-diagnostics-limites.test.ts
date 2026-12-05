import { describe, expect, it } from "vitest";
import {
  buildOrganizationDiagnostics,
  type RawDiagnostics,
  type RawGrant,
} from "./organization-diagnostics";

const NOW_MS = Date.parse("2026-10-16T12:00:00.000Z");
const HOUR_MS = 3_600_000;
const SEVEN_DAYS_MS = 7 * 24 * HOUR_MS;

const catalog = [
  { flagValue: null, key: "goals.active.max", limitValue: 1, planId: "free" },
  { flagValue: null, key: "images.active.max", limitValue: 50, planId: "free" },
  {
    flagValue: null,
    key: "images.per_product.max",
    limitValue: 1,
    planId: "free",
  },
  { flagValue: false, key: "offline.write", limitValue: null, planId: "free" },
  { flagValue: false, key: "public_catalog", limitValue: null, planId: "free" },
  {
    flagValue: null,
    key: "variants.active.max",
    limitValue: 50,
    planId: "free",
  },
  { flagValue: null, key: "goals.active.max", limitValue: 3, planId: "pro" },
  {
    flagValue: null,
    key: "images.active.max",
    limitValue: 5000,
    planId: "pro",
  },
  {
    flagValue: null,
    key: "images.per_product.max",
    limitValue: 10,
    planId: "pro",
  },
  { flagValue: true, key: "offline.write", limitValue: null, planId: "pro" },
  { flagValue: true, key: "public_catalog", limitValue: null, planId: "pro" },
  {
    flagValue: null,
    key: "variants.active.max",
    limitValue: 2000,
    planId: "pro",
  },
];

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function raw(overrides: Partial<RawDiagnostics> = {}): RawDiagnostics {
  return {
    billing: null,
    billingEvents: {
      byStatus: {},
      lastReceivedAt: null,
      maxAttempts: 0,
      oldestUnprocessedAt: null,
    },
    grants: [],
    now: iso(NOW_MS),
    offline: { activeGrants: 0, devices: 0, lastSeenAt: null },
    organization: {
      authorizationEpoch: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      currency: "BRL",
      id: "org-limites",
      members: 1,
      name: "Loja sintetica",
      status: "active",
      timezone: "America/Sao_Paulo",
    },
    planCatalog: catalog,
    sync: { last7Days: {}, lastReceivedAt: null, rejectedByCode: {} },
    usage: {
      activeGoals: 0,
      archivedProducts: 0,
      images: 0,
      maxImagesPerProduct: 0,
      products: 0,
      variants: 0,
    },
    ...overrides,
  };
}

function grant(overrides: Partial<RawGrant> = {}): RawGrant {
  return {
    expiresAt: iso(NOW_MS + 30 * 24 * HOUR_MS),
    flagValue: null,
    id: "0199c0c0-0000-7000-8000-0000000000b1",
    key: "variants.active.max",
    limitValue: 100,
    revokedAt: null,
    startsAt: iso(NOW_MS - 24 * HOUR_MS),
    ...overrides,
  };
}

function attentionCodes(report: RawDiagnostics): string[] {
  return buildOrganizationDiagnostics(report).attention.map(
    (item) => item.code
  );
}

describe("a grant revoked at the instant it starts", () => {
  const startsAt = iso(NOW_MS - 24 * HOUR_MS);

  it("was never in force: it raises nothing", () => {
    const report = buildOrganizationDiagnostics(
      raw({ grants: [grant({ revokedAt: startsAt, startsAt })] })
    );
    expect(report.entitlements.raisedByGrant).toEqual([]);
    expect(
      report.quotas.find((line) => line.key === "variants.active.max")?.limit
    ).toBe(50);
  });

  it("is in force when it was revoked 1 ms after it started", () => {
    const report = buildOrganizationDiagnostics(
      raw({
        grants: [grant({ revokedAt: iso(Date.parse(startsAt) + 1), startsAt })],
      })
    );
    expect(report.entitlements.raisedByGrant).toEqual(["variants.active.max"]);
    expect(
      report.quotas.find((line) => line.key === "variants.active.max")?.limit
    ).toBe(100);
  });

  it("was never in force when revoked 1 ms before it started", () => {
    const report = buildOrganizationDiagnostics(
      raw({
        grants: [grant({ revokedAt: iso(Date.parse(startsAt) - 1), startsAt })],
      })
    );
    expect(report.entitlements.raisedByGrant).toEqual([]);
  });
});

describe("a billing event waiting to be processed", () => {
  function withOldestUnprocessed(ageMs: number): RawDiagnostics {
    return raw({
      billingEvents: {
        byStatus: { received: 1 },
        lastReceivedAt: iso(NOW_MS - ageMs),
        maxAttempts: 0,
        oldestUnprocessedAt: iso(NOW_MS - ageMs),
      },
    });
  }

  it("is not stuck at exactly 1 hour", () => {
    expect(attentionCodes(withOldestUnprocessed(HOUR_MS))).toEqual([]);
  });

  it("is stuck at 1 hour and 1 ms", () => {
    expect(attentionCodes(withOldestUnprocessed(HOUR_MS + 1))).toEqual([
      "billing_events_stuck",
    ]);
  });

  it("is not stuck at 1 hour minus 1 ms", () => {
    expect(attentionCodes(withOldestUnprocessed(HOUR_MS - 1))).toEqual([]);
  });

  it("is not stuck when there is no event waiting", () => {
    expect(attentionCodes(raw())).toEqual([]);
  });
});

describe("the 7-day warning that a grant is ending", () => {
  it("does not warn when the grant ends in exactly 7 days", () => {
    expect(
      attentionCodes(
        raw({ grants: [grant({ expiresAt: iso(NOW_MS + SEVEN_DAYS_MS) })] })
      )
    ).toEqual([]);
  });

  it("warns when the grant ends 1 ms short of 7 days", () => {
    expect(
      attentionCodes(
        raw({
          grants: [grant({ expiresAt: iso(NOW_MS + SEVEN_DAYS_MS - 1) })],
        })
      )
    ).toEqual(["grant_ending_soon"]);
  });

  it("warns when the grant ends 1 ms from now", () => {
    expect(
      attentionCodes(raw({ grants: [grant({ expiresAt: iso(NOW_MS + 1) })] }))
    ).toEqual(["grant_ending_soon"]);
  });

  it("does not warn when the grant ends right now", () => {
    expect(
      attentionCodes(raw({ grants: [grant({ expiresAt: iso(NOW_MS) })] }))
    ).toEqual([]);
  });

  it("does not warn when the grant ended 1 ms ago", () => {
    expect(
      attentionCodes(raw({ grants: [grant({ expiresAt: iso(NOW_MS - 1) })] }))
    ).toEqual([]);
  });

  it("does not warn when the grant ended days ago", () => {
    expect(
      attentionCodes(
        raw({ grants: [grant({ expiresAt: iso(NOW_MS - 3 * 24 * HOUR_MS) })] })
      )
    ).toEqual([]);
  });

  it("does not warn about a revoked grant that would end within 7 days", () => {
    expect(
      attentionCodes(
        raw({
          grants: [
            grant({
              expiresAt: iso(NOW_MS + 24 * HOUR_MS),
              revokedAt: iso(NOW_MS - HOUR_MS),
            }),
          ],
        })
      )
    ).toEqual([]);
  });

  it("warns once when one of several grants is inside the window", () => {
    expect(
      attentionCodes(
        raw({
          grants: [
            grant({ expiresAt: iso(NOW_MS + SEVEN_DAYS_MS) }),
            grant({
              expiresAt: iso(NOW_MS + SEVEN_DAYS_MS - 1),
              id: "0199c0c0-0000-7000-8000-0000000000b2",
            }),
          ],
        })
      )
    ).toEqual(["grant_ending_soon"]);
  });
});
