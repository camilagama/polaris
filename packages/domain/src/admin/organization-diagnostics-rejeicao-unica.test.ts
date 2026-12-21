import { describe, expect, it } from "vitest";
import {
  buildOrganizationDiagnostics,
  type RawDiagnostics,
} from "./organization-diagnostics";

function raw(rejected: number): RawDiagnostics {
  return {
    billing: null,
    billingEvents: {
      byStatus: {},
      lastReceivedAt: null,
      maxAttempts: 0,
      oldestUnprocessedAt: null,
    },
    grants: [],
    now: "2026-10-16T12:00:00.000Z",
    offline: { activeGrants: 0, devices: 0, lastSeenAt: null },
    organization: {
      authorizationEpoch: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      currency: "BRL",
      id: "org-1",
      members: 1,
      name: "Loja",
      status: "active",
      timezone: "America/Sao_Paulo",
    },
    planCatalog: ["free", "pro"].flatMap((planId) => [
      { flagValue: null, key: "goals.active.max", limitValue: 1, planId },
      { flagValue: null, key: "images.active.max", limitValue: 50, planId },
      { flagValue: null, key: "images.per_product.max", limitValue: 1, planId },
      { flagValue: false, key: "offline.write", limitValue: null, planId },
      { flagValue: false, key: "public_catalog", limitValue: null, planId },
      { flagValue: null, key: "variants.active.max", limitValue: 50, planId },
    ]),
    sync: {
      last7Days: rejected === 0 ? {} : { rejected },
      lastReceivedAt: null,
      rejectedByCode: {},
    },
    usage: {
      activeGoals: 0,
      archivedProducts: 0,
      images: 0,
      maxImagesPerProduct: 0,
      products: 0,
      variants: 0,
    },
  };
}

describe("o aviso de rejeições da sincronização", () => {
  it("aparece com uma só rejeição nos últimos 7 dias", () => {
    expect(buildOrganizationDiagnostics(raw(1)).attention).toEqual([
      { code: "sync_rejections" },
    ]);
  });

  it("não aparece sem rejeição", () => {
    expect(buildOrganizationDiagnostics(raw(0)).attention).toEqual([]);
  });
});
