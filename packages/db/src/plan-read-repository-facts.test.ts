import { INITIAL_PLAN_CATALOG } from "@polaris/domain/billing/entitlements";
import { drizzle } from "drizzle-orm/pg-proxy";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantRequestTransaction } from "./tenant-transaction";

const mocks = vi.hoisted(() => ({
  countActiveGoals: vi.fn(),
  countActiveImages: vi.fn(),
  countFreeableArchivedProducts: vi.fn(),
  countOrganizationVariants: vi.fn(),
  listBillingPrices: vi.fn(),
  readDatabaseNow: vi.fn(),
  readPlanCatalog: vi.fn(),
  resolveEffectiveEntitlements: vi.fn(),
}));

vi.mock("./billing-repository", () => ({
  listBillingPrices: mocks.listBillingPrices,
  readDatabaseNow: mocks.readDatabaseNow,
  readPlanCatalog: mocks.readPlanCatalog,
  resolveEffectiveEntitlements: mocks.resolveEffectiveEntitlements,
}));
vi.mock("./goal-repository", () => ({
  countActiveGoals: mocks.countActiveGoals,
}));
vi.mock("./media-repository", () => ({
  countActiveImages: mocks.countActiveImages,
}));
vi.mock("./product-repository", () => ({
  countFreeableArchivedProducts: mocks.countFreeableArchivedProducts,
  countOrganizationVariants: mocks.countOrganizationVariants,
}));

const { readOwnerPlanTenantFacts } = await import("./plan-read-repository");

const ORGANIZATION = "org-own";
const scope = { organizationId: ORGANIZATION };
/** 31 October at 22:00 in São Paulo, already November in UTC. */
const LAST_EVENING_OF_OCTOBER = new Date("2026-11-01T01:00:00.000Z");

const SALES = [
  { occurredOn: "2026-09-15", organizationId: ORGANIZATION },
  { occurredOn: "2026-10-20", organizationId: ORGANIZATION },
  { occurredOn: "2026-10-20", organizationId: ORGANIZATION },
  { occurredOn: "2025-01-01", organizationId: "org-other" },
];
const PRODUCTS = [
  { deletedAt: null, organizationId: ORGANIZATION },
  { deletedAt: null, organizationId: ORGANIZATION },
  { deletedAt: "2026-10-01", organizationId: ORGANIZATION },
  { deletedAt: null, organizationId: "org-other" },
];
const ORGANIZATIONS = [
  { id: "org-other", timezone: "Asia/Tokyo" },
  { id: ORGANIZATION, timezone: "America/Sao_Paulo" },
];

/** Answers the three statements the repository builds itself, with the aggregate and the filters each one asks for. */
function answer(statement: string, params: unknown[]): unknown[][] {
  if (statement.includes('from "sales"')) {
    const own = statement.includes('"sales"."organization_id" = $1')
      ? SALES.filter((sale) => sale.organizationId === params[0])
      : SALES;
    const dates = own.map((sale) => sale.occurredOn).sort();
    const first = statement.includes("min(") ? dates[0] : dates.at(-1);
    const total = statement.includes("count(distinct")
      ? new Set(dates).size
      : dates.length;
    return [[first ?? null, total]];
  }
  if (statement.includes('from "products"')) {
    const rows = PRODUCTS.filter(
      (product) =>
        !(
          (statement.includes('"products"."organization_id" = $1') &&
            product.organizationId !== params[0]) ||
          (statement.includes('"products"."deleted_at" is null') &&
            product.deletedAt !== null)
        )
    );
    return [[rows.length]];
  }
  const rows = statement.includes('"organizations"."id" = $1')
    ? ORGANIZATIONS.filter((organization) => organization.id === params[0])
    : ORGANIZATIONS;
  return rows.map((organization) => [organization.timezone]);
}

const transaction = drizzle((statement, params) =>
  Promise.resolve({ rows: answer(statement, params) })
) as unknown as TenantRequestTransaction;

const PRICES = [{ cycle: "monthly", id: "price-1" }];

describe("readOwnerPlanTenantFacts: the numbers the plan screen shows", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listBillingPrices.mockResolvedValue(PRICES);
    mocks.readPlanCatalog.mockResolvedValue(INITIAL_PLAN_CATALOG);
    mocks.readDatabaseNow.mockResolvedValue(LAST_EVENING_OF_OCTOBER);
    vi.useFakeTimers({
      now: new Date("2027-03-10T12:00:00.000Z"),
      toFake: ["Date"],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the store's own sales and products not deleted, each under its own name", async () => {
    const facts = await readOwnerPlanTenantFacts(transaction, scope);

    expect(facts.kept.sales).toBe(3);
    expect(facts.kept.products).toBe(2);
  });

  it("counts the history months from the first sale to the database's now, in the store's time zone", async () => {
    const facts = await readOwnerPlanTenantFacts(transaction, scope);

    expect(facts.kept.historyMonths).toBe(2);
  });

  it("hands the active prices to the screen", async () => {
    const facts = await readOwnerPlanTenantFacts(transaction, scope);

    expect(facts.prices).toEqual(PRICES);
  });

  it("counts the variants of the server's organization", async () => {
    mocks.countOrganizationVariants.mockImplementation(
      (_transaction: unknown, organizationId: string) =>
        Promise.resolve(organizationId === ORGANIZATION ? 7 : 0)
    );

    const facts = await readOwnerPlanTenantFacts(transaction, scope);

    expect(facts.usage.variants).toBe(7);
  });
});
