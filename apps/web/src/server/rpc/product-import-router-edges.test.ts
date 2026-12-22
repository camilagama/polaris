import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type {
  ProductImportRowInput,
  ProductImportRowResult,
} from "@polaris/contracts";
import { TenantAuthorizationError } from "@polaris/db/tenant-transaction";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "./router";

const importBatchMock = vi.hoisted(() => vi.fn());

vi.mock("../use-cases/import-product-batch", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../use-cases/import-product-batch")
  >()),
  importProductBatch: importBatchMock,
}));

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const requestedOrganizationId = "0199c2d0-0000-7000-8000-0000000000f9";
const importId = "0199c2d0-0000-7000-8000-00000000f001";
const requestId = "5f0a6c1e-3b9d-4f5e-8a7b-1c2d3e4f5a6b";
const productId = "0199c2d0-0000-7000-8000-0000000000b1";
const identity = {
  capability: "product:create",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

const row: ProductImportRowInput = {
  categoryId: null,
  description: null,
  initialStock: {
    commandId: "0199c2d0-0000-7000-8000-0000000000c1",
    quantity: 3,
    unitCost: "12.50",
  },
  listPrice: "59.90",
  name: "Camiseta",
  productId,
  rowNumber: 2,
  variantId: "0199c2d0-0000-7000-8000-0000000000c2",
};

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function setup(
  options: {
    findExistingProductNames?: (...args: unknown[]) => Promise<string[]>;
    namesError?: Error;
  } = {}
) {
  const requested: { capability: string; organizationId: string }[] = [];
  const router = createRpcRouter({
    findExistingProductNames:
      options.findExistingProductNames ?? (() => Promise.resolve([])),
    withTenantRequestContext: (input: {
      capability: string;
      operation: (transaction: unknown, id: typeof identity) => unknown;
      requestedOrganizationId: string;
    }) => {
      requested.push({
        capability: input.capability,
        organizationId: input.requestedOrganizationId,
      });
      if (options.namesError) {
        return Promise.reject(options.namesError);
      }
      return Promise.resolve(input.operation({}, identity));
    },
    withTenantRequestSequence: (input: {
      capability: string;
      operation: (inTransaction: unknown) => unknown;
      requestedOrganizationId: string;
    }) => {
      requested.push({
        capability: input.capability,
        organizationId: input.requestedOrganizationId,
      });
      return Promise.resolve(input.operation(() => Promise.resolve()));
    },
  } as unknown as Overrides);
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: {
      origin: "https://polaris.example.invalid",
      "x-request-id": requestId,
    },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  const client = createORPCClient(link) as unknown as {
    product: {
      importBatch: (input: unknown) => Promise<unknown>;
      namesExisting: (input: unknown) => Promise<{ names: string[] }>;
    };
  };
  return { client, requested };
}

afterEach(() => {
  importBatchMock.mockReset();
  vi.restoreAllMocks();
});

const oneRowOf: Record<
  ProductImportRowResult["status"],
  ProductImportRowResult
> = {
  conflict: {
    reason: "ids_used_with_other_data",
    rowNumber: 2,
    status: "conflict",
  },
  created: { productId, rowNumber: 2, status: "created" },
  exists_by_name: { rowNumber: 2, status: "exists_by_name" },
  invalid: {
    field: "name",
    reason: "forbidden_text",
    rowNumber: 2,
    status: "invalid",
  },
  limit_reached: { rowNumber: 2, status: "limit_reached" },
  repeated: { productId, rowNumber: 2, status: "repeated" },
};

const statuses = Object.keys(oneRowOf) as ProductImportRowResult["status"][];

describe("product.importBatch", () => {
  it.each(statuses)(
    "logs one line counting the %s row, with the request and the import, and zero for the other statuses",
    async (status) => {
      const info = vi
        .spyOn(console, "info")
        .mockImplementation(() => undefined);
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
      importBatchMock.mockResolvedValue({
        organizationId,
        results: [oneRowOf[status]],
      });
      const { client } = setup();

      await client.product.importBatch({
        importId,
        organizationId: requestedOrganizationId,
        rows: [row],
      });

      const lines = [...info.mock.calls, ...log.mock.calls]
        .map((call) => JSON.stringify(call))
        .filter((text) => text.includes("product_import_batch"))
        .map((text) => JSON.parse(text)[0]);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        conflict: 0,
        created: 0,
        event: "product_import_batch",
        exists_by_name: 0,
        importId,
        invalid: 0,
        limit_reached: 0,
        repeated: 0,
        requestId,
        rows: 1,
        [status]: 1,
      });
    }
  );

  it("authorizes the organization the call names under product:create and hands the import the audit request ID", async () => {
    importBatchMock.mockResolvedValue({
      organizationId,
      results: [oneRowOf.created],
    });
    const { client, requested } = setup();

    await client.product.importBatch({
      importId,
      organizationId: requestedOrganizationId,
      rows: [row],
    });

    expect(requested).toEqual([
      { capability: "product:create", organizationId: requestedOrganizationId },
    ]);
    expect(importBatchMock).toHaveBeenCalledWith(
      expect.anything(),
      [row],
      { requestId },
      expect.anything()
    );
  });
});

describe("product.namesExisting", () => {
  it("asks the store only about each name once, trimmed, that is not blank nor forbidden", async () => {
    const findExistingProductNames = vi.fn(() => Promise.resolve([]));
    const { client } = setup({ findExistingProductNames });

    await client.product.namesExisting({
      names: ["  Bolsa ", "Bolsa", "   ", "Bolsa\u0000", "Meia", "Meia "],
      organizationId,
    });

    expect(findExistingProductNames).toHaveBeenCalledExactlyOnceWith(
      {},
      identity,
      ["Bolsa", "Meia"]
    );
  });

  it("authorizes the organization the call names", async () => {
    const { client, requested } = setup();

    await client.product.namesExisting({
      names: ["Bolsa"],
      organizationId: requestedOrganizationId,
    });

    expect(requested).toEqual([
      { capability: "catalog:read", organizationId: requestedOrganizationId },
    ]);
  });

  it("answers a refusal of the session or the membership as FORBIDDEN", async () => {
    const { client } = setup({
      namesError: new TenantAuthorizationError("tenant_access_denied"),
    });

    await expect(
      client.product.namesExisting({ names: ["Bolsa"], organizationId })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
