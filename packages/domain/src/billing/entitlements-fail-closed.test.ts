import { describe, expect, it } from "vitest";
import {
  assertFlag,
  type EffectiveEntitlements,
  EntitlementDeniedError,
  INITIAL_PLAN_CATALOG,
  type PlanEntitlementRow,
  type PlanEntitlements,
  planCatalogFromRows,
  resolveEntitlements,
} from "./entitlements";

const now = new Date("2026-10-14T12:00:00.000Z");
const later = new Date("2026-10-21T12:00:00.000Z");

const LIMITS: readonly string[] = [
  "goals.active.max",
  "images.active.max",
  "images.per_product.max",
  "variants.active.max",
];

const rowsOf = (overrides: Record<string, number> = {}): PlanEntitlementRow[] =>
  (["free", "pro"] as const).flatMap((planId) =>
    Object.entries(INITIAL_PLAN_CATALOG[planId]).map(([key, value]) => {
      const isLimit = LIMITS.includes(key);
      return {
        flagValue: isLimit ? null : (value as boolean),
        key,
        limitValue: isLimit
          ? (overrides[`${planId}:${key}`] ?? (value as number))
          : null,
        planId,
      };
    })
  );

const freeFacts = { accessEndsAt: null, state: "free" } as const;

describe("a plan catalog read from the database and the entitlements built on it", () => {
  it("hands out each plan frozen, so no caller changes what another one reads", () => {
    const catalog = planCatalogFromRows(rowsOf());

    expect(Object.isFrozen(catalog.free)).toBe(true);
    expect(Object.isFrozen(catalog.pro)).toBe(true);
  });

  it("a grant of true never changes a limit, whatever the limit is", () => {
    const catalog = planCatalogFromRows(rowsOf({ "free:goals.active.max": 0 }));

    const result = resolveEntitlements({
      catalog,
      facts: freeFacts,
      grants: [{ expiresAt: later, key: "goals.active.max", value: true }],
      now,
    });

    expect(result.values["goals.active.max"]).toBe(0);
    expect(result.raisedByGrant).toEqual([]);
  });

  it("a flag that the entitlements do not carry is refused, never allowed", () => {
    const resolved = resolveEntitlements({
      catalog: INITIAL_PLAN_CATALOG,
      facts: freeFacts,
      now,
    });
    const withoutFlag: EffectiveEntitlements = {
      ...resolved,
      values: {
        ...resolved.values,
        "offline.write": undefined,
      } as unknown as PlanEntitlements,
    };

    expect(() => assertFlag(withoutFlag, "offline.write")).toThrow(
      EntitlementDeniedError
    );
  });
});
