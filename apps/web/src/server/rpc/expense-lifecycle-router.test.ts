import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ExpenseReadModel } from "@polaris/contracts";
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
 * What the Despesas screen sends and gets back when the shopkeeper edits,
 * voids or restores an expense, filters the list and pages through it. The
 * repository is replaced; every value below is written by hand.
 */
const requestIdPattern = /^[0-9a-f-]{36}$/i;
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const categoryId = "0199c2d0-0000-7000-8000-0000000000c1";
const expenseId = "0199c2d0-0000-7000-8000-0000000000e1";
const saleId = "0199c2d0-0000-7000-8000-0000000000a5";
const ruleId = "0199c2d0-0000-7000-8000-0000000000f1";
const identity: TenantRequestIdentity = {
  capability: "expense:create",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};

const createdAt = new Date("2026-10-10T12:00:00.000Z");
const updatedAt = new Date("2026-10-12T09:30:00.000Z");
const voidedAt = new Date("2026-10-13T08:15:00.000Z");
const expenseRow = {
  amount: "1650.00",
  categoryGroup: "operational",
  categoryId,
  categoryName: "Aluguel",
  competenceOn: "2026-10-05",
  createdAt,
  description: "Aluguel de outubro",
  id: expenseId,
  organizationId,
  payee: "Imobiliária Sol",
  recurringRuleId: ruleId,
  saleId,
  updatedAt,
  version: 3,
  voidedAt: null,
};
const expenseModel = {
  amount: "1650.00",
  categoryGroup: "operational",
  categoryId,
  categoryName: "Aluguel",
  competenceOn: "2026-10-05",
  createdAt: "2026-10-10T12:00:00.000Z",
  description: "Aluguel de outubro",
  id: expenseId,
  organizationId,
  payee: "Imobiliária Sol",
  recurringRuleId: ruleId,
  saleId,
  status: "active",
  updatedAt: "2026-10-12T09:30:00.000Z",
  version: 3,
  voidedAt: null,
};

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Change = Promise<{ changed: boolean; expense: ExpenseReadModel }>;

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
      create: (input: unknown) => Promise<ExpenseReadModel>;
      list: (input: unknown) => Promise<{
        count: number;
        expenses: ExpenseReadModel[];
        nextCursor: string | null;
        total: string;
      }>;
      restore: (input: unknown) => Change;
      update: (input: unknown) => Change;
      void: (input: unknown) => Change;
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

const editedExpense = {
  amount: "1650.00",
  categoryId,
  competenceOn: "2026-10-05",
  description: "Aluguel de outubro",
  expectedVersion: 2,
  id: expenseId,
  organizationId: "requested-org",
  payee: "Imobiliária Sol",
  saleId,
};

describe("expense lifecycle RPCs", () => {
  it.each([true, false])(
    "edits with every field the form sent and says changed=%s",
    async (changed) => {
      const updateExpense = vi.fn(async () => ({
        changed,
        expense: expenseRow,
      }));
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { updateExpense },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(client.expense.update(editedExpense)).resolves.toEqual({
        changed,
        expense: expenseModel,
      });
      expect(updateExpense).toHaveBeenCalledWith({}, identity, {
        amount: "1650.00",
        categoryId,
        competenceOn: "2026-10-05",
        description: "Aluguel de outubro",
        expectedVersion: 2,
        id: expenseId,
        payee: "Imobiliária Sol",
        requestId: expect.stringMatching(requestIdPattern),
        saleId,
      });
    }
  );

  it("sends no payee and no sale when the form left them empty", async () => {
    const updateExpense = vi.fn(async () => ({
      changed: true,
      expense: { ...expenseRow, payee: null, saleId: null },
    }));
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { updateExpense },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.update({
        ...editedExpense,
        payee: undefined,
        saleId: undefined,
      })
    ).resolves.toMatchObject({
      expense: { payee: null, saleId: null },
    });
    expect(updateExpense).toHaveBeenCalledWith(
      {},
      identity,
      expect.objectContaining({ payee: null, saleId: null })
    );
  });

  it.each([true, false])(
    "voids with the version and ID sent, shows the void date and says changed=%s",
    async (changed) => {
      const voidExpense = vi.fn(async () => ({
        changed,
        expense: { ...expenseRow, version: 4, voidedAt },
      }));
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { voidExpense },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.expense.void({
          expectedVersion: 3,
          id: expenseId,
          organizationId: "requested-org",
        })
      ).resolves.toEqual({
        changed,
        expense: {
          ...expenseModel,
          status: "voided",
          version: 4,
          voidedAt: "2026-10-13T08:15:00.000Z",
        },
      });
      expect(voidExpense).toHaveBeenCalledWith({}, identity, {
        expectedVersion: 3,
        id: expenseId,
        requestId: expect.stringMatching(requestIdPattern),
      });
    }
  );

  it.each([true, false])(
    "restores with the version and ID sent, shows the expense active again and says changed=%s",
    async (changed) => {
      const restoreExpense = vi.fn(async () => ({
        changed,
        expense: { ...expenseRow, version: 5 },
      }));
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { restoreExpense },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.expense.restore({
          expectedVersion: 4,
          id: expenseId,
          organizationId: "requested-org",
        })
      ).resolves.toEqual({
        changed,
        expense: { ...expenseModel, version: 5 },
      });
      expect(restoreExpense).toHaveBeenCalledWith({}, identity, {
        expectedVersion: 4,
        id: expenseId,
        requestId: expect.stringMatching(requestIdPattern),
      });
    }
  );

  it("creates an expense keeping the payee and the sale it was linked to", async () => {
    const createExpense = vi.fn(async () => expenseRow);
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { createExpense },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.create({
        amount: "1650.00",
        categoryId,
        competenceOn: "2026-10-05",
        description: "Aluguel de outubro",
        organizationId: "requested-org",
        payee: "Imobiliária Sol",
        saleId,
      })
    ).resolves.toEqual(expenseModel);
    expect(createExpense).toHaveBeenCalledWith({}, identity, {
      amount: "1650.00",
      categoryId,
      competenceOn: "2026-10-05",
      description: "Aluguel de outubro",
      payee: "Imobiliária Sol",
      requestId: expect.stringMatching(requestIdPattern),
      saleId,
    });
  });

  it("creates an expense with no payee and no sale as null in both", async () => {
    const createExpense = vi.fn(async () => ({
      ...expenseRow,
      payee: null,
      saleId: null,
    }));
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { createExpense },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.create({
        amount: "1650.00",
        categoryId,
        competenceOn: "2026-10-05",
        description: "Aluguel de outubro",
        organizationId: "requested-org",
      })
    ).resolves.toEqual({ ...expenseModel, payee: null, saleId: null });
    expect(createExpense).toHaveBeenCalledWith({}, identity, {
      amount: "1650.00",
      categoryId,
      competenceOn: "2026-10-05",
      description: "Aluguel de outubro",
      payee: null,
      requestId: expect.stringMatching(requestIdPattern),
      saleId: null,
    });
  });

  it("forwards every list filter and answers the voided rows with all their fields", async () => {
    const listExpenses = vi.fn(async () => ({
      count: 7,
      expenses: [
        { ...expenseRow, voidedAt },
        { ...expenseRow, id: "0199c2d0-0000-7000-8000-0000000000e2" },
      ],
      nextCursor: "2026-10-05|0199c2d0-0000-7000-8000-0000000000e2",
      total: "3300.00",
      totalsByCategory: [
        {
          categoryArchived: false,
          categoryId,
          categoryName: "Aluguel",
          count: 7,
          total: "3300.00",
        },
      ],
    }));
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { listExpenses },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.list({
        categoryId,
        cursor: "2026-10-09|0199c2d0-0000-7000-8000-0000000000e0",
        from: "2026-10-01",
        limit: 25,
        organizationId: "requested-org",
        status: "voided",
        to: "2026-10-31",
      })
    ).resolves.toEqual({
      count: 7,
      expenses: [
        {
          ...expenseModel,
          status: "voided",
          voidedAt: "2026-10-13T08:15:00.000Z",
        },
        { ...expenseModel, id: "0199c2d0-0000-7000-8000-0000000000e2" },
      ],
      nextCursor: "2026-10-05|0199c2d0-0000-7000-8000-0000000000e2",
      total: "3300.00",
      totalsByCategory: [
        {
          categoryArchived: false,
          categoryId,
          categoryName: "Aluguel",
          count: 7,
          total: "3300.00",
        },
      ],
    });
    expect(listExpenses).toHaveBeenCalledWith({}, identity, {
      categoryId,
      cursor: "2026-10-09|0199c2d0-0000-7000-8000-0000000000e0",
      from: "2026-10-01",
      limit: 25,
      status: "voided",
      to: "2026-10-31",
    });
  });

  it("asks for 100 active expenses without date or category filters when the screen sends none", async () => {
    const listExpenses = vi.fn(async () => ({
      count: 0,
      expenses: [],
      nextCursor: null,
      total: "0.00",
      totalsByCategory: [],
    }));
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { listExpenses },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.list({ organizationId })
    ).resolves.toMatchObject({ count: 0, expenses: [], total: "0.00" });
    expect(listExpenses).toHaveBeenCalledWith({}, identity, {
      categoryId: null,
      cursor: null,
      from: null,
      limit: 100,
      status: "active",
      to: null,
    });
  });

  it("answers the next cursor and the totals of each category exactly as the repository gave them when no filter is sent", async () => {
    const otherCategoryId = "0199c2d0-0000-7000-8000-0000000000c2";
    const listExpenses = vi.fn(async () => ({
      count: 3,
      expenses: [expenseRow],
      nextCursor: "2026-10-05|0199c2d0-0000-7000-8000-0000000000e1",
      total: "1700.50",
      totalsByCategory: [
        {
          categoryArchived: false,
          categoryId,
          categoryName: "Aluguel",
          count: 2,
          total: "1650.00",
        },
        {
          categoryArchived: true,
          categoryId: otherCategoryId,
          categoryName: "Brindes",
          count: 1,
          total: "50.50",
        },
      ],
    }));
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { listExpenses },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(client.expense.list({ organizationId })).resolves.toEqual({
      count: 3,
      expenses: [expenseModel],
      nextCursor: "2026-10-05|0199c2d0-0000-7000-8000-0000000000e1",
      total: "1700.50",
      totalsByCategory: [
        {
          categoryArchived: false,
          categoryId,
          categoryName: "Aluguel",
          count: 2,
          total: "1650.00",
        },
        {
          categoryArchived: true,
          categoryId: otherCategoryId,
          categoryName: "Brindes",
          count: 1,
          total: "50.50",
        },
      ],
    });
    expect(listExpenses).toHaveBeenCalledWith({}, identity, {
      categoryId: null,
      cursor: null,
      from: null,
      limit: 100,
      status: "active",
      to: null,
    });
  });

  it("opens every expense operation under expense:create for the organization the screen named", async () => {
    const calls: TenantCall[] = [];
    const change = { changed: true, expense: expenseRow };
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: {
          createExpense: vi.fn(async () => expenseRow),
          listExpenses: vi.fn(async () => ({
            count: 0,
            expenses: [],
            nextCursor: null,
            total: "0.00",
            totalsByCategory: [],
          })),
          restoreExpense: vi.fn(async () => change),
          updateExpense: vi.fn(async () => change),
          voidExpense: vi.fn(async () => change),
        },
        withTenantRequestContext: tenantStub(calls),
      })
    );
    const target = {
      expectedVersion: 1,
      id: expenseId,
      organizationId: "requested-org",
    };

    await client.expense.create({ ...editedExpense, id: undefined });
    await client.expense.update(editedExpense);
    await client.expense.void(target);
    await client.expense.restore(target);
    await client.expense.list({ organizationId: "requested-org" });

    expect(calls).toEqual(
      Array.from({ length: 5 }, () => ({
        capability: "expense:create",
        requestedOrganizationId: "requested-org",
      }))
    );
  });
});
