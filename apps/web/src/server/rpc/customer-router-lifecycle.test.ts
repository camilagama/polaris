import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { CustomerReadModel } from "@polaris/contracts";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "@polaris/db/tenant-transaction";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

/**
 * What the customer screen sends and gets back when the shopkeeper archives,
 * restores, edits or anonymizes a customer, or opens the archived list. The
 * repository is replaced; every value below is written by hand.
 */
const requestIdPattern = /^[0-9a-f-]{36}$/i;
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const customerId = "0199c2d0-0000-7000-8000-000000000010";
const identity: TenantRequestIdentity = {
  capability: "customer:update",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};

const archivedAt = new Date("2026-10-12T09:30:00.000Z");
const activeRow = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: new Date("2026-10-10T12:00:00.000Z"),
  email: "ana@example.com",
  id: customerId,
  name: "Ana Silva",
  notes: "Cliente desde a loja antiga",
  organizationId,
  phone: "+5511999990000",
  updatedAt: new Date("2026-10-10T12:00:00.000Z"),
  version: 1,
};

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Change = Promise<{ changed: boolean; customer: CustomerReadModel }>;

function createRpcClient(router: ReturnType<typeof createRpcRouter>) {
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    customer: {
      anonymizeForPrivacy: (input: unknown) => Change;
      archive: (input: unknown) => Change;
      list: (input: unknown) => Promise<{ customers: CustomerReadModel[] }>;
      restore: (input: unknown) => Change;
      update: (input: unknown) => Change;
    };
  };
}

function tenantStub(onCall?: (capability: string) => void) {
  return async <T>(input: TenantRequestContextInput<T>): Promise<T> => {
    onCall?.(input.capability);
    return await input.operation({} as TenantRequestTransaction, identity);
  };
}

describe("customer lifecycle RPCs", () => {
  it("archives with the version and ID sent, an audit request ID, and answers the archive date", async () => {
    let capability = "";
    const archiveCustomer = vi.fn(async () => ({
      changed: true,
      customer: { ...activeRow, archivedAt, version: 3 },
    }));
    const client = createRpcClient(
      createRpcRouter({
        archiveCustomer,
        withTenantRequestContext: tenantStub((value) => {
          capability = value;
        }),
      })
    );

    await expect(
      client.customer.archive({
        expectedVersion: 2,
        id: customerId,
        organizationId: "requested-org",
      })
    ).resolves.toMatchObject({
      changed: true,
      customer: {
        archivedAt: "2026-10-12T09:30:00.000Z",
        notes: "Cliente desde a loja antiga",
        organizationId,
        status: "archived",
        version: 3,
      },
    });
    expect(capability).toBe("customer:update");
    expect(archiveCustomer).toHaveBeenCalledWith({}, identity, {
      expectedVersion: 2,
      id: customerId,
      requestId: expect.stringMatching(requestIdPattern),
    });
  });

  it("restores with the version and ID sent and tells when nothing changed", async () => {
    let capability = "";
    const restoreCustomer = vi.fn(async () => ({
      changed: false,
      customer: { ...activeRow, version: 4 },
    }));
    const client = createRpcClient(
      createRpcRouter({
        restoreCustomer,
        withTenantRequestContext: tenantStub((value) => {
          capability = value;
        }),
      })
    );

    await expect(
      client.customer.restore({
        expectedVersion: 4,
        id: customerId,
        organizationId,
      })
    ).resolves.toMatchObject({
      changed: false,
      customer: { archivedAt: null, status: "active", version: 4 },
    });
    expect(capability).toBe("customer:update");
    expect(restoreCustomer).toHaveBeenCalledWith({}, identity, {
      expectedVersion: 4,
      id: customerId,
      requestId: expect.stringMatching(requestIdPattern),
    });
  });

  it("sends every edited field to the repository, with the version and an audit request ID", async () => {
    const updateCustomer = vi.fn(async () => ({
      changed: false,
      customer: activeRow,
    }));
    const client = createRpcClient(
      createRpcRouter({
        updateCustomer,
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.customer.update({
        email: "bia@example.com",
        expectedVersion: 4,
        id: customerId,
        name: "Bia Souza",
        notes: "Prefere pagar no Pix",
        organizationId,
        phone: "+5511988887777",
      })
    ).resolves.toMatchObject({ changed: false });
    expect(updateCustomer).toHaveBeenCalledWith({}, identity, {
      email: "bia@example.com",
      expectedVersion: 4,
      id: customerId,
      name: "Bia Souza",
      notes: "Prefere pagar no Pix",
      phone: "+5511988887777",
      requestId: expect.stringMatching(requestIdPattern),
    });
  });

  it("anonymizes with an audit request ID and tells when nothing changed", async () => {
    const anonymizeCustomerForPrivacy = vi.fn(async () => ({
      changed: false,
      customer: { ...activeRow, archivedAt, version: 5 },
    }));
    const client = createRpcClient(
      createRpcRouter({
        anonymizeCustomerForPrivacy,
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.customer.anonymizeForPrivacy({
        expectedVersion: 5,
        id: customerId,
        organizationId,
      })
    ).resolves.toMatchObject({ changed: false, customer: { version: 5 } });
    expect(anonymizeCustomerForPrivacy).toHaveBeenCalledWith({}, identity, {
      expectedVersion: 5,
      id: customerId,
      requestId: expect.stringMatching(requestIdPattern),
    });
  });

  it.each(["archived", "all"] as const)(
    "asks the repository for the %s list when the screen asks for it",
    async (status) => {
      const listCustomers = vi.fn(async () => [
        { ...activeRow, archivedAt, lastPurchaseOn: null, version: 2 },
      ]);
      const client = createRpcClient(
        createRpcRouter({
          listCustomers,
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.customer.list({ organizationId, status })
      ).resolves.toMatchObject({
        customers: [{ id: customerId, status: "archived" }],
      });
      expect(listCustomers).toHaveBeenCalledWith({}, identity, { status });
    }
  );
});
