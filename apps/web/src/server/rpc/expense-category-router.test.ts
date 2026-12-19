import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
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
 * What the Despesas "Categorias" screen sends and gets back when the
 * shopkeeper creates, renames, archives or restores a category, and when it
 * lists them. The repository is replaced; every value below is written by hand.
 */
const requestIdPattern = /^[0-9a-f-]{36}$/i;
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const categoryId = "0199c2d0-0000-7000-8000-0000000000c1";
const rentCategoryId = "0199c2d0-0000-7000-8000-0000000000c2";
const identity: TenantRequestIdentity = {
  capability: "expense:create",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};

const createdAt = new Date("2026-10-10T12:00:00.000Z");
const updatedAt = new Date("2026-10-12T09:30:00.000Z");
const archivedAt = new Date("2026-10-13T08:15:00.000Z");
const marketingRow = {
  archivedAt: null,
  createdAt,
  groupKey: "commercial",
  id: categoryId,
  name: "Marketing",
  organizationId,
  systemKey: null,
  updatedAt,
  version: 1,
};
const marketingModel = {
  archivedAt: null,
  createdAt: "2026-10-10T12:00:00.000Z",
  groupKey: "commercial",
  id: categoryId,
  name: "Marketing",
  organizationId,
  status: "active",
  systemKey: null,
  updatedAt: "2026-10-12T09:30:00.000Z",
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

type Change = Promise<{
  category: ExpenseCategoryReadModel;
  changed: boolean;
}>;

function createRpcClient(router: ReturnType<typeof createRpcRouter>) {
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    expense: {
      archiveCategory: (input: unknown) => Change;
      createCategory: (input: unknown) => Promise<ExpenseCategoryReadModel>;
      listCategories: (
        input: unknown
      ) => Promise<{ categories: ExpenseCategoryReadModel[] }>;
      renameCategory: (input: unknown) => Change;
      restoreCategory: (input: unknown) => Change;
    };
  };
}

interface TenantCall {
  capability: string;
  requestedOrganizationId: string;
}

function tenantStub(calls?: TenantCall[]) {
  return async <T>(input: TenantRequestContextInput<T>): Promise<T> => {
    calls?.push({
      capability: input.capability,
      requestedOrganizationId: input.requestedOrganizationId,
    });
    return await input.operation({} as TenantRequestTransaction, identity);
  };
}

describe("expense category RPCs", () => {
  it("creates a category with the group and name sent, an audit request ID, and answers every field", async () => {
    const createExpenseCategory = vi.fn(async () => marketingRow);
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { createExpenseCategory },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.createCategory({
        group: "commercial",
        name: "Marketing",
        organizationId: "requested-org",
      })
    ).resolves.toEqual(marketingModel);
    expect(createExpenseCategory).toHaveBeenCalledWith({}, identity, {
      group: "commercial",
      name: "Marketing",
      requestId: expect.stringMatching(requestIdPattern),
    });
  });

  it.each([
    [true, "Marketing digital", 4],
    [false, "Marketing", 3],
  ])(
    "renames with the version and ID sent and says changed=%s",
    async (changed, name, version) => {
      const renameExpenseCategory = vi.fn(async () => ({
        category: { ...marketingRow, name, version },
        changed,
      }));
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { renameExpenseCategory },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.expense.renameCategory({
          expectedVersion: 3,
          id: categoryId,
          name: "Marketing digital",
          organizationId: "requested-org",
        })
      ).resolves.toEqual({
        category: { ...marketingModel, name, version },
        changed,
      });
      expect(renameExpenseCategory).toHaveBeenCalledWith({}, identity, {
        expectedVersion: 3,
        id: categoryId,
        name: "Marketing digital",
        requestId: expect.stringMatching(requestIdPattern),
      });
    }
  );

  it.each([true, false])(
    "archives with the version and ID sent, shows the archive date and says changed=%s",
    async (changed) => {
      const archiveExpenseCategory = vi.fn(async () => ({
        category: { ...marketingRow, archivedAt, version: 3 },
        changed,
      }));
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { archiveExpenseCategory },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.expense.archiveCategory({
          expectedVersion: 2,
          id: categoryId,
          organizationId: "requested-org",
        })
      ).resolves.toEqual({
        category: {
          ...marketingModel,
          archivedAt: "2026-10-13T08:15:00.000Z",
          status: "archived",
          version: 3,
        },
        changed,
      });
      expect(archiveExpenseCategory).toHaveBeenCalledWith({}, identity, {
        expectedVersion: 2,
        id: categoryId,
        requestId: expect.stringMatching(requestIdPattern),
      });
    }
  );

  it.each([true, false])(
    "restores with the version and ID sent, shows the category active again and says changed=%s",
    async (changed) => {
      const restoreExpenseCategory = vi.fn(async () => ({
        category: { ...marketingRow, version: 4 },
        changed,
      }));
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { restoreExpenseCategory },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.expense.restoreCategory({
          expectedVersion: 3,
          id: categoryId,
          organizationId: "requested-org",
        })
      ).resolves.toEqual({
        category: { ...marketingModel, version: 4 },
        changed,
      });
      expect(restoreExpenseCategory).toHaveBeenCalledWith({}, identity, {
        expectedVersion: 3,
        id: categoryId,
        requestId: expect.stringMatching(requestIdPattern),
      });
    }
  );

  it.each(["archived", "all"])(
    "lists the %s categories, in the order the repository gave, with the system key and group of each",
    async (status) => {
      const listExpenseCategories = vi.fn(async () => [
        {
          ...marketingRow,
          archivedAt,
          groupKey: "operational",
          id: rentCategoryId,
          name: "Aluguel",
          systemKey: "rent",
          version: 2,
        },
        marketingRow,
      ]);
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { listExpenseCategories },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.expense.listCategories({ organizationId, status })
      ).resolves.toEqual({
        categories: [
          {
            ...marketingModel,
            archivedAt: "2026-10-13T08:15:00.000Z",
            groupKey: "operational",
            id: rentCategoryId,
            name: "Aluguel",
            status: "archived",
            systemKey: "rent",
            version: 2,
          },
          marketingModel,
        ],
      });
      expect(listExpenseCategories).toHaveBeenCalledWith({}, identity, {
        status,
      });
    }
  );

  it("lists only active categories when the screen sends no status", async () => {
    const listExpenseCategories = vi.fn(async () => []);
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { listExpenseCategories },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.listCategories({ organizationId })
    ).resolves.toEqual({ categories: [] });
    expect(listExpenseCategories).toHaveBeenCalledOnce();
    expect(listExpenseCategories).toHaveBeenCalledWith({}, identity, {
      status: "active",
    });
  });

  it("opens every category operation under expense:create for the organization the screen named", async () => {
    const calls: TenantCall[] = [];
    const change = { category: marketingRow, changed: true };
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: {
          archiveExpenseCategory: vi.fn(async () => change),
          createExpenseCategory: vi.fn(async () => marketingRow),
          listExpenseCategories: vi.fn(async () => []),
          renameExpenseCategory: vi.fn(async () => change),
          restoreExpenseCategory: vi.fn(async () => change),
        },
        withTenantRequestContext: tenantStub(calls),
      })
    );
    const target = {
      expectedVersion: 1,
      id: categoryId,
      organizationId: "requested-org",
    };

    await client.expense.createCategory({
      group: "other",
      name: "Outros",
      organizationId: "requested-org",
    });
    await client.expense.renameCategory({ ...target, name: "Novo nome" });
    await client.expense.archiveCategory(target);
    await client.expense.restoreCategory(target);
    await client.expense.listCategories({ organizationId: "requested-org" });

    expect(calls).toEqual(
      Array.from({ length: 5 }, () => ({
        capability: "expense:create",
        requestedOrganizationId: "requested-org",
      }))
    );
  });
});
