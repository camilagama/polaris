import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ConfirmedSaleReadModel } from "@polaris/contracts";
import type { ConfirmSaleResult } from "@polaris/db/sale-repository";
import type { TenantRequestTransaction } from "@polaris/db/tenant-transaction";
import { SaleNotFoundError } from "@polaris/domain/sales/sale-errors";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const requestId = "0199c2d0-0000-7000-8000-0000000000aa";
const commandId = "0199c2d0-0000-7000-8000-000000000001";
const variantId = "0199c2d0-0000-7000-8000-000000000002";
const productId = "0199c2d0-0000-7000-8000-000000000003";
const saleId = "0199c2d0-0000-7000-8000-000000000004";
const profileId = "0199c2d0-0000-7000-8000-000000000005";
const customerId = "0199c2d0-0000-7000-8000-000000000011";

const identity = {
  capability: "sale:read" as const,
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

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function client(overrides: Record<string, unknown>) {
  const app = createServerApp({
    rpcRouter: createRpcRouter(overrides as unknown as Overrides),
  });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, bindings)),
    headers: {
      origin: "https://polaris.example.invalid",
      "x-request-id": requestId,
    },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    sale: {
      assignCustomer: (input: unknown) => Promise<unknown>;
      confirm: (input: unknown) => Promise<ConfirmedSaleReadModel>;
      get: (input: unknown) => Promise<unknown>;
      getCustomerLink: (input: unknown) => Promise<unknown>;
      list: (input: unknown) => Promise<{
        sales: { hasReturns: boolean }[];
      }>;
    };
  };
}

const tenant = <T>(input: TenantRequestContextInput<T>): Promise<T> =>
  input.operation({} as TenantRequestTransaction, identity);

/** Answers with a refusal, so that only what the handler asked of the context is looked at. */
function refusingTenant() {
  return vi.fn((_input: TenantRequestContextInput<unknown>) =>
    Promise.reject(new SaleNotFoundError())
  );
}

const unknownFee = {
  amount: null,
  fixedAmount: null,
  mode: "unknown",
  percentage: null,
};
const payment: ConfirmSaleResult["payment"] = {
  amount: "89.90",
  anticipationFee: unknownFee,
  anticipationRequested: false,
  expectedSettlementDays: null,
  installmentPlan: null,
  installments: null,
  method: "pix",
  paymentProfileId: profileId,
  paymentProfileName: "Maquininha",
  paymentProfileRuleId: null,
  paymentProfileVersion: 2,
  processingFee: unknownFee,
};
const confirmed: ConfirmSaleResult = {
  adjustments: [],
  items: [
    {
      chargedUnitPrice: "179.80",
      listedUnitPrice: "179.80",
      position: 0,
      productId,
      productLabel: "Camiseta",
      quantity: 1,
      unitCost: null,
      variantId,
    },
  ],
  payment,
  payments: [
    { ...payment, position: 0 },
    { ...payment, position: 1 },
  ],
  replayed: false,
  sale: {
    commandId,
    confirmedAt: new Date("2026-10-13T18:30:01.000Z"),
    currency: "BRL",
    id: saleId,
    occurredAt: new Date("2026-10-13T18:30:00.000Z"),
    occurredOn: "2026-10-13",
    recordedAt: null,
  },
  totals: {
    discountTotal: "0.00",
    freightTotal: "0.00",
    paymentSurchargeTotal: "0.00",
    subtotal: "179.80",
    surchargeTotal: "0.00",
    totalDue: "179.80",
  },
};

const confirmInput = {
  adjustments: [],
  commandId,
  commandVersion: 1,
  items: [
    {
      chargedUnitPrice: "179.80",
      listedUnitPrice: "179.80",
      quantity: 1,
      variantId,
    },
  ],
  occurredAt: "2026-10-13T15:30:00-03:00",
  organizationId,
  payment: {
    anticipationRequested: false,
    installmentPlan: "issuer",
    installments: 3,
    method: "credit_card",
  },
  paymentProfile: { expectedVersion: 2, id: profileId },
};

describe("sale.confirm", () => {
  it("answers each part of a split payment with its own position, and records the request id", async () => {
    const confirmSale = vi.fn(
      (_transaction: unknown, _identity: unknown, _command: unknown) =>
        Promise.resolve(confirmed)
    );

    const answer = await client({
      confirmSale,
      withTenantRequestContext: tenant,
    }).sale.confirm(confirmInput);

    expect(answer.payments?.map((part) => part.position)).toEqual([0, 1]);
    expect(confirmSale.mock.calls[0]?.[2]).toMatchObject({ requestId });
  });
});

describe("sale.list", () => {
  it("says which sales have returns", async () => {
    const answer = await client({
      listSales: () =>
        Promise.resolve({
          hasMore: false,
          sales: [
            {
              cancelledAt: null,
              confirmedAt: new Date("2026-10-13T18:30:01.000Z"),
              customerId: null,
              customerName: null,
              hasReturns: true,
              id: saleId,
              itemCount: 1,
              occurredAt: new Date("2026-10-13T18:30:00.000Z"),
              occurredOn: "2026-10-13",
              paymentMethod: "pix",
              paymentMethods: ["pix"],
              status: "confirmed",
              totalDue: "179.80",
            },
          ],
        }),
      withTenantRequestContext: tenant,
    }).sale.list({ organizationId });

    expect(answer.sales[0]?.hasReturns).toBe(true);
  });

  it("asks the repository for the page after the given offset", async () => {
    const listSales = vi.fn(
      (_transaction: unknown, _identity: unknown, _options: unknown) =>
        Promise.resolve({ hasMore: false, sales: [] })
    );

    await client({
      listSales,
      withTenantRequestContext: tenant,
    }).sale.list({ offset: 50, organizationId });

    expect(listSales.mock.calls[0]?.[2]).toMatchObject({ offset: 50 });
  });
});

describe("the reads of sales", () => {
  it.each([
    ["sale.list", "list", { organizationId }],
    ["sale.get", "get", { organizationId, saleId }],
  ] as const)("%s reads in one repeatable-read snapshot", async (...row) => {
    const [, procedure, input] = row;
    const withTenantRequestContext = refusingTenant();

    await expect(
      client({ withTenantRequestContext }).sale[procedure](input)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(withTenantRequestContext.mock.calls[0]?.[0]).toMatchObject({
      capability: "sale:read",
      isolationLevel: "repeatable read",
    });
  });

  it("reads the customer link history only for who can link customers", async () => {
    const withTenantRequestContext = refusingTenant();

    await expect(
      client({ withTenantRequestContext }).sale.getCustomerLink({
        organizationId,
        saleId,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(withTenantRequestContext.mock.calls[0]?.[0]).toMatchObject({
      capability: "sale:assign_customer",
    });
  });
});

describe("sale.assignCustomer", () => {
  it("records the request id with the change of the link", async () => {
    const changeSaleCustomerLink = vi.fn(
      (_transaction: unknown, _identity: unknown, _command: unknown) =>
        Promise.resolve({
          changed: true,
          link: {
            current: { customerId, version: 1 },
            history: [],
            saleId,
          },
        })
    );

    await client({
      changeSaleCustomerLink,
      withTenantRequestContext: tenant,
    }).sale.assignCustomer({
      customerId,
      expectedVersion: 0,
      organizationId,
      saleId,
    });

    expect(changeSaleCustomerLink.mock.calls[0]?.[2]).toMatchObject({
      requestId,
    });
  });
});
