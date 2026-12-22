import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { PeriodSummaryReadModel } from "@polaris/contracts";
import type { TenantRequestTransaction } from "@polaris/db/tenant-transaction";
import { periodResult } from "@polaris/domain/economics/sale-economics";
import { logger } from "@polaris/observability/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const NOW = new Date("2026-03-01T12:00:00.000Z");
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const identity = {
  capability: "report:read" as const,
  organizationId,
  role: "owner" as const,
  userId: "verified-session-user",
};
const bindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const tenant = <T>(input: TenantRequestContextInput<T>): Promise<T> =>
  input.operation({} as TenantRequestTransaction, identity);

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function client(overrides: Overrides) {
  const app = createServerApp({
    rpcRouter: createRpcRouter({
      withTenantRequestContext: tenant,
      ...overrides,
    }),
  });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, bindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    report: {
      dailySales: (input: unknown) => Promise<unknown>;
      periodSummary: (input: unknown) => Promise<PeriodSummaryReadModel>;
    };
  };
}

const chain = {
  anticipationFees: "1.00",
  cogs: "2.00",
  commercialSurcharges: "3.00",
  contributionMargin: "4.00",
  discounts: "5.00",
  estimatedOperatingResult: "6.00",
  grossProfit: "7.00",
  grossSales: "8.00",
  linkedExpenses: "9.00",
  netSales: "10.00",
  operatingExpenses: "11.00",
  processingFees: "12.00",
  returns: "13.00",
};

const range = { from: "2026-02-01", organizationId, to: "2026-02-28" };

const periodRead = () => ({
  daily: [],
  reads: { days: 0, products: 0 },
  result: { ...periodResult([], []), ...chain },
});

describe("report.periodSummary", () => {
  it("puts each amount of the result in its own line of the chain", async () => {
    const summary = await client({
      readPeriodSummary: async () => periodRead(),
    }).report.periodSummary(range);

    expect(summary.chain).toEqual(chain);
  });

  it("records how long the read took, and that no ranking was asked for", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);

    await client({
      readPeriodSummary: () => {
        vi.setSystemTime(new Date(NOW.getTime() + 250));
        return Promise.resolve(periodRead());
      },
    }).report.periodSummary(range);

    expect(info).toHaveBeenCalledWith(
      "report_period_summary_read",
      expect.objectContaining({ durationMs: 250, topProducts: 0 })
    );
  });
});

describe("report.dailySales", () => {
  it("records how long the read took", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);

    await client({
      readDailySales: () => {
        vi.setSystemTime(new Date(NOW.getTime() + 250));
        return Promise.resolve({ count: [0], from: range.from, net: ["0.00"] });
      },
    }).report.dailySales(range);

    expect(info).toHaveBeenCalledWith(
      "report_daily_sales_read",
      expect.objectContaining({ durationMs: 250 })
    );
  });
});
