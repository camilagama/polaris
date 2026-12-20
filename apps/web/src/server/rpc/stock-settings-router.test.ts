import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import {
  TenantAuthorizationError,
  type TenantRequestIdentity,
  type TenantRequestTransaction,
} from "@polaris/db/tenant-transaction";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const requestIdPattern = /^[0-9a-f-]{36}$/i;
const identity: TenantRequestIdentity = {
  capability: "organization:manage",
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

interface StockSettingsClient {
  stockSettings: {
    get: (input: unknown) => Promise<{ lowStockThreshold: number | null }>;
    save: (
      input: unknown
    ) => Promise<{ changed: boolean; lowStockThreshold: number | null }>;
  };
}

function client(router: ReturnType<typeof createRpcRouter>) {
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as StockSettingsClient;
}

function tenantStub(
  onCall?: (input: { capability: string; requested: string }) => void
) {
  return async <T>(input: TenantRequestContextInput<T>): Promise<T> => {
    onCall?.({
      capability: input.capability,
      requested: input.requestedOrganizationId,
    });
    return await input.operation({} as TenantRequestTransaction, identity);
  };
}

describe("stock settings RPCs", () => {
  it("reads the limit asking the stock-reading capability for the requested store", async () => {
    const asked: Array<{ capability: string; requested: string }> = [];
    const readStockSettings = vi.fn(() =>
      Promise.resolve({ lowStockThreshold: 4 })
    );
    const answer = await client(
      createRpcRouter({
        stockSettingsRepository: { readStockSettings },
        withTenantRequestContext: tenantStub((call) => asked.push(call)),
      })
    ).stockSettings.get({ organizationId });
    expect(answer).toEqual({ lowStockThreshold: 4 });
    expect(asked).toEqual([
      { capability: "inventory:read", requested: organizationId },
    ]);
    expect(readStockSettings).toHaveBeenCalledWith({}, identity);
  });

  it("reads an unset limit as null (off)", async () => {
    const answer = await client(
      createRpcRouter({
        stockSettingsRepository: {
          readStockSettings: () => Promise.resolve({ lowStockThreshold: null }),
        },
        withTenantRequestContext: tenantStub(),
      })
    ).stockSettings.get({ organizationId });
    expect(answer).toEqual({ lowStockThreshold: null });
  });

  it("saves asking the store-management capability, with the request id of the audit and the identity's store", async () => {
    const asked: Array<{ capability: string; requested: string }> = [];
    const saveStockSettings = vi.fn(
      (
        _transaction: unknown,
        _identity: unknown,
        saving: { lowStockThreshold: number | null }
      ) =>
        Promise.resolve({
          changed: true,
          lowStockThreshold: saving.lowStockThreshold,
        })
    );
    const answer = await client(
      createRpcRouter({
        stockSettingsRepository: { saveStockSettings },
        withTenantRequestContext: tenantStub((call) => asked.push(call)),
      })
    ).stockSettings.save({ lowStockThreshold: 3, organizationId });
    expect(answer).toEqual({ changed: true, lowStockThreshold: 3 });
    expect(asked).toEqual([
      { capability: "organization:manage", requested: organizationId },
    ]);
    expect(saveStockSettings).toHaveBeenCalledTimes(1);
    const [, savedIdentity, saved] = saveStockSettings.mock.calls[0] ?? [];
    expect(savedIdentity).toEqual(identity);
    expect(saved).toEqual({
      lowStockThreshold: 3,
      requestId: expect.stringMatching(requestIdPattern),
    });
  });

  it("saves null to turn the warning off", async () => {
    const saveStockSettings = vi.fn(
      (_transaction: unknown, _identity: unknown, _saving: unknown) =>
        Promise.resolve({ changed: true, lowStockThreshold: null })
    );
    await client(
      createRpcRouter({
        stockSettingsRepository: { saveStockSettings },
        withTenantRequestContext: tenantStub(),
      })
    ).stockSettings.save({ lowStockThreshold: null, organizationId });
    const [, , saved] = saveStockSettings.mock.calls[0] ?? [];
    expect(saved).toMatchObject({ lowStockThreshold: null });
  });

  it.each([
    ["zero", 0],
    ["ten thousand", 10_000],
    ["negative", -1],
    ["fractional", 1.5],
    ["text", "abc"],
    ["numeric text", "5"],
    ["missing", undefined],
  ])(
    "refuses a %s limit at the server and runs nothing",
    async (_label, value) => {
      const saveStockSettings = vi.fn();
      const asked: unknown[] = [];
      const rejection = client(
        createRpcRouter({
          stockSettingsRepository: { saveStockSettings },
          withTenantRequestContext: tenantStub((call) => asked.push(call)),
        })
      ).stockSettings.save({ lowStockThreshold: value, organizationId });
      await expect(rejection).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(asked).toEqual([]);
      expect(saveStockSettings).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["membership", new TenantAuthorizationError("tenant_access_denied")],
    ["capability", new TenantAuthorizationError("capability_denied")],
    ["closed store", new TenantAuthorizationError("organization_closed")],
  ])(
    "a %s refusal answers FORBIDDEN on save and on read, with no repository work",
    async (_label, error) => {
      const repository = {
        readStockSettings: vi.fn(),
        saveStockSettings: vi.fn(),
      };
      const stockClient = client(
        createRpcRouter({
          stockSettingsRepository: repository,
          withTenantRequestContext: vi.fn(() => Promise.reject(error)),
        })
      ).stockSettings;
      await expect(
        stockClient.save({ lowStockThreshold: 3, organizationId })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(stockClient.get({ organizationId })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      expect(repository.saveStockSettings).not.toHaveBeenCalled();
      expect(repository.readStockSettings).not.toHaveBeenCalled();
    }
  );

  it("answers BAD_REQUEST when the repository itself refuses the value", async () => {
    const { InvalidStockSettingsError } = await import(
      "@polaris/db/stock-settings-repository"
    );
    await expect(
      client(
        createRpcRouter({
          stockSettingsRepository: {
            saveStockSettings: () =>
              Promise.reject(new InvalidStockSettingsError()),
          },
          withTenantRequestContext: tenantStub(),
        })
      ).stockSettings.save({ lowStockThreshold: 3, organizationId })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
