import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { PaymentProfileReadModel } from "@polaris/contracts";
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
 * What the "Formas de receber" screen sends and gets back when the shopkeeper
 * archives, restores or edits a profile, and the rule fields it shows. The
 * repository is replaced; every value below is written by hand.
 */
const requestIdPattern = /^[0-9a-f-]{36}$/i;
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const profileId = "0199c2d0-0000-7000-8000-000000000051";
const cardRuleId = "0199c2d0-0000-7000-8000-000000000052";
const pixRuleId = "0199c2d0-0000-7000-8000-000000000053";
const identity: TenantRequestIdentity = {
  capability: "organization:manage",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};

const at = new Date("2026-10-11T12:00:00.000Z");
const archivedAt = new Date("2026-10-13T08:15:00.000Z");
const ruleDefaults = {
  archivedAt: null,
  createdAt: at,
  organizationId,
  paymentProfileId: profileId,
  updatedAt: at,
};
const profileRow = {
  archivedAt: null,
  createdAt: at,
  id: profileId,
  name: "Stone",
  organizationId,
  rules: [
    {
      ...ruleDefaults,
      anticipationFeeFixedAmount: "0.10",
      anticipationFeeMode: "fixed_and_percentage",
      anticipationFeePercentage: "1.800000",
      expectedSettlementDays: 30,
      id: cardRuleId,
      installmentPlan: "merchant",
      installments: 6,
      method: "credit_card",
      processingFeeFixedAmount: null,
      processingFeeMode: "percentage",
      processingFeePercentage: "3.200000",
    },
    {
      ...ruleDefaults,
      anticipationFeeFixedAmount: null,
      anticipationFeeMode: "percentage",
      anticipationFeePercentage: "0.500000",
      expectedSettlementDays: 1,
      id: pixRuleId,
      installmentPlan: null,
      installments: null,
      method: "pix",
      processingFeeFixedAmount: "0.30",
      processingFeeMode: "fixed",
      processingFeePercentage: null,
    },
  ],
  updatedAt: at,
  version: 2,
};

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Change = Promise<{ changed: boolean; profile: PaymentProfileReadModel }>;

function createRpcClient(router: ReturnType<typeof createRpcRouter>) {
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    paymentProfile: {
      archive: (input: unknown) => Change;
      list: (input: unknown) => Promise<{
        profiles: PaymentProfileReadModel[];
      }>;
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

describe("payment profile lifecycle RPCs", () => {
  it("archives with the version and ID sent, and answers the profile as archived", async () => {
    let capability = "";
    const archivePaymentProfile = vi.fn(async () => ({
      changed: true,
      profile: { ...profileRow, archivedAt, version: 3 },
    }));
    const client = createRpcClient(
      createRpcRouter({
        archivePaymentProfile,
        withTenantRequestContext: tenantStub((value) => {
          capability = value;
        }),
      })
    );

    await expect(
      client.paymentProfile.archive({
        expectedVersion: 2,
        id: profileId,
        organizationId: "requested-org",
      })
    ).resolves.toMatchObject({
      changed: true,
      profile: {
        archivedAt: "2026-10-13T08:15:00.000Z",
        organizationId,
        status: "archived",
        version: 3,
      },
    });
    expect(capability).toBe("organization:manage");
    expect(archivePaymentProfile).toHaveBeenCalledWith({}, identity, {
      expectedVersion: 2,
      id: profileId,
      requestId: expect.stringMatching(requestIdPattern),
    });
  });

  it("tells the archive changed nothing when the profile was already archived", async () => {
    const archivePaymentProfile = vi.fn(async () => ({
      changed: false,
      profile: { ...profileRow, archivedAt, version: 3 },
    }));
    const client = createRpcClient(
      createRpcRouter({
        archivePaymentProfile,
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.paymentProfile.archive({
        expectedVersion: 3,
        id: profileId,
        organizationId,
      })
    ).resolves.toMatchObject({
      changed: false,
      profile: { status: "archived", version: 3 },
    });
  });

  it("restores with the version and ID sent and tells when nothing changed", async () => {
    let capability = "";
    const restorePaymentProfile = vi.fn(async () => ({
      changed: false,
      profile: { ...profileRow, version: 4 },
    }));
    const client = createRpcClient(
      createRpcRouter({
        restorePaymentProfile,
        withTenantRequestContext: tenantStub((value) => {
          capability = value;
        }),
      })
    );

    await expect(
      client.paymentProfile.restore({
        expectedVersion: 4,
        id: profileId,
        organizationId,
      })
    ).resolves.toMatchObject({
      changed: false,
      profile: { archivedAt: null, status: "active", version: 4 },
    });
    expect(capability).toBe("organization:manage");
    expect(restorePaymentProfile).toHaveBeenCalledWith({}, identity, {
      expectedVersion: 4,
      id: profileId,
      requestId: expect.stringMatching(requestIdPattern),
    });
  });

  it("tells the edit changed nothing when the repository says so", async () => {
    const updatePaymentProfile = vi.fn(async () => ({
      changed: false,
      profile: profileRow,
    }));
    const client = createRpcClient(
      createRpcRouter({
        updatePaymentProfile,
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.paymentProfile.update({
        expectedVersion: 2,
        id: profileId,
        name: "Stone",
        organizationId,
        rules: [
          {
            anticipationFee: {
              fixedAmount: null,
              mode: "unknown",
              percentage: null,
            },
            expectedSettlementDays: 1,
            installmentPlan: null,
            installments: null,
            method: "pix",
            processingFee: {
              fixedAmount: "0.30",
              mode: "fixed",
              percentage: null,
            },
          },
        ],
      })
    ).resolves.toMatchObject({ changed: false });
  });

  it("answers every rule field the screen shows: both fees, the settlement days and the rule ID", async () => {
    const listPaymentProfiles = vi.fn(async () => [profileRow]);
    const client = createRpcClient(
      createRpcRouter({
        listPaymentProfiles,
        withTenantRequestContext: tenantStub(),
      })
    );

    const { profiles } = await client.paymentProfile.list({
      organizationId,
      status: "active",
    });

    expect(profiles[0]?.rules).toEqual([
      {
        anticipationFee: {
          fixedAmount: "0.10",
          mode: "fixed_and_percentage",
          percentage: "1.800000",
        },
        expectedSettlementDays: 30,
        id: cardRuleId,
        installmentPlan: "merchant",
        installments: 6,
        method: "credit_card",
        processingFee: {
          fixedAmount: null,
          mode: "percentage",
          percentage: "3.200000",
        },
      },
      {
        anticipationFee: {
          fixedAmount: null,
          mode: "percentage",
          percentage: "0.500000",
        },
        expectedSettlementDays: 1,
        id: pixRuleId,
        installmentPlan: null,
        installments: null,
        method: "pix",
        processingFee: {
          fixedAmount: "0.30",
          mode: "fixed",
          percentage: null,
        },
      },
    ]);
  });
});
