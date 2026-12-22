import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "@polaris/db/tenant-transaction";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const requestIdPattern = /^[0-9a-f-]{36}$/i;
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const requestedOrganizationId = "0199c2d0-0000-7000-8000-0000000000f9";
const productA = "0199c2d0-0000-7000-8000-0000000000a1";
const productB = "0199c2d0-0000-7000-8000-0000000000a2";
const identity: TenantRequestIdentity = {
  capability: "catalog:publish",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};
const profileRow = {
  createdAt: new Date("2026-10-16T12:00:00.000Z"),
  description: null,
  instagram: null,
  organizationId,
  publicName: "Loja da Ana",
  published: false,
  publishedAt: null,
  slug: "loja-da-ana",
  updatedAt: new Date("2026-10-16T12:00:00.000Z"),
  version: 3,
  whatsapp: null,
};

const baseBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Repository = NonNullable<
  NonNullable<Parameters<typeof createRpcRouter>[0]>["publicCatalogRepository"]
>;

function setup(
  repository: Repository,
  bindings: WorkerBindings = baseBindings
) {
  const requested: string[] = [];
  const router = createRpcRouter({
    publicCatalogRepository: repository,
    withTenantRequestContext: async <T>(
      input: TenantRequestContextInput<T>
    ): Promise<T> => {
      requested.push(input.requestedOrganizationId);
      return await input.operation({} as TenantRequestTransaction, identity);
    },
  });
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, bindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  const client = createORPCClient(link) as unknown as {
    publicCatalog: {
      saveProfile: (input: unknown) => Promise<unknown>;
      setup: (input: unknown) => Promise<{ publicOrigin: string | null }>;
      unpublishProducts: (input: unknown) => Promise<unknown>;
    };
  };
  return { client, requested };
}

const emptySetup = () =>
  Promise.resolve({ enabled: false, profile: null, publishedProductIds: [] });

describe("publicCatalog.setup", () => {
  it("reads under the organization the call names, for the tenant context to authorize", async () => {
    const { client, requested } = setup({ readPublicCatalogSetup: emptySetup });

    await client.publicCatalog.setup({
      organizationId: requestedOrganizationId,
    });

    expect(requested).toEqual([requestedOrganizationId]);
  });

  it("says the public origin without the spaces around it and without the trailing slash", async () => {
    const { client } = setup(
      { readPublicCatalogSetup: emptySetup },
      { ...baseBindings, CATALOG_ORIGIN: "  https://catalogo.example/  " }
    );

    const result = await client.publicCatalog.setup({ organizationId });

    expect(result.publicOrigin).toBe("https://catalogo.example");
  });

  it.each([
    ["is not configured", baseBindings],
    ["is blank", { ...baseBindings, CATALOG_ORIGIN: "   " }],
  ])("says no public origin when it %s", async (_case, bindings) => {
    const { client } = setup({ readPublicCatalogSetup: emptySetup }, bindings);

    const result = await client.publicCatalog.setup({ organizationId });

    expect(result.publicOrigin).toBeNull();
  });
});

describe("publicCatalog.saveProfile", () => {
  it("hands the repository null for each optional field the call leaves out", async () => {
    const savePublicCatalogProfile = vi.fn(() => Promise.resolve(profileRow));
    const { client } = setup({ savePublicCatalogProfile });

    await client.publicCatalog.saveProfile({
      expectedVersion: 2,
      organizationId,
      publicName: "Loja da Ana",
      slug: "loja-da-ana",
    });

    expect(savePublicCatalogProfile).toHaveBeenCalledWith({}, identity, {
      description: null,
      expectedVersion: 2,
      instagram: null,
      publicName: "Loja da Ana",
      requestId: expect.stringMatching(requestIdPattern),
      slug: "loja-da-ana",
      whatsapp: null,
    });
  });
});

describe("publicCatalog.saveProfile with every optional field", () => {
  it("hands the repository the description, the Instagram and the WhatsApp the call names", async () => {
    const savePublicCatalogProfile = vi.fn(() => Promise.resolve(profileRow));
    const { client } = setup({ savePublicCatalogProfile });

    await client.publicCatalog.saveProfile({
      description: "Roupas feitas à mão",
      expectedVersion: 2,
      instagram: "loja.ana",
      organizationId,
      publicName: "Loja da Ana",
      slug: "loja-da-ana",
      whatsapp: "5511912345678",
    });

    expect(savePublicCatalogProfile).toHaveBeenCalledWith(
      {},
      identity,
      expect.objectContaining({
        description: "Roupas feitas à mão",
        instagram: "loja.ana",
        whatsapp: "5511912345678",
      })
    );
  });
});

describe("publicCatalog.unpublishProducts", () => {
  it("takes the named products off with an audit request ID", async () => {
    const unpublishProducts = vi.fn(() => Promise.resolve({ unpublished: 2 }));
    const { client } = setup({ unpublishProducts });

    const result = await client.publicCatalog.unpublishProducts({
      organizationId,
      productIds: [productA, productB],
    });

    expect(unpublishProducts).toHaveBeenCalledWith({}, identity, {
      productIds: [productA, productB],
      requestId: expect.stringMatching(requestIdPattern),
    });
    expect(result).toEqual({ unpublished: 2 });
  });
});
