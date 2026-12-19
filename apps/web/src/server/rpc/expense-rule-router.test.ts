import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ExpenseRuleReadModel } from "@polaris/contracts";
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

/**
 * What the Despesas "Recorrentes" screen sends and gets back when the
 * shopkeeper creates, edits, pauses or restores a recurring expense, and when
 * it lists them. The repository is replaced; every value below is written by hand.
 */
const requestIdPattern = /^[0-9a-f-]{36}$/i;
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const categoryId = "0199c2d0-0000-7000-8000-0000000000c1";
const ruleId = "0199c2d0-0000-7000-8000-0000000000f1";
const otherRuleId = "0199c2d0-0000-7000-8000-0000000000f2";
const identity: TenantRequestIdentity = {
  capability: "expense:create",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};

const createdAt = new Date("2026-10-10T12:00:00.000Z");
const updatedAt = new Date("2026-10-12T09:30:00.000Z");
const archivedAt = new Date("2026-10-13T08:15:00.000Z");
const ruleRow = {
  amount: "89.90",
  archivedAt: null,
  categoryGroup: "operational",
  categoryId,
  categoryName: "Internet",
  createdAt,
  description: "Internet da loja",
  endsOn: "2027-06-30",
  frequency: "weekly",
  generatedCount: 4,
  id: ruleId,
  nextOccurrenceOn: "2026-10-19",
  organizationId,
  payee: "Provedor Rápido",
  startsOn: "2026-09-28",
  updatedAt,
  version: 2,
};
const ruleModel = {
  amount: "89.90",
  archivedAt: null,
  categoryGroup: "operational",
  categoryId,
  categoryName: "Internet",
  createdAt: "2026-10-10T12:00:00.000Z",
  description: "Internet da loja",
  endsOn: "2027-06-30",
  frequency: "weekly",
  generatedCount: 4,
  id: ruleId,
  nextOccurrenceOn: "2026-10-19",
  organizationId,
  payee: "Provedor Rápido",
  startsOn: "2026-09-28",
  status: "active",
  updatedAt: "2026-10-12T09:30:00.000Z",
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

type Change = Promise<{ changed: boolean; rule: ExpenseRuleReadModel }>;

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
      archiveRule: (input: unknown) => Change;
      createRule: (input: unknown) => Promise<ExpenseRuleReadModel>;
      listRules: (input: unknown) => Promise<{ rules: ExpenseRuleReadModel[] }>;
      restoreRule: (input: unknown) => Change;
      updateRule: (input: unknown) => Change;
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

const editedRule = {
  amount: "89.90",
  categoryId,
  description: "Internet da loja",
  endsOn: "2027-06-30",
  expectedVersion: 2,
  id: ruleId,
  organizationId: "requested-org",
  payee: "Provedor Rápido",
};

describe("recurring expense rule RPCs", () => {
  it("creates a rule with the end date, the payee and the frequency sent, and answers every field", async () => {
    const createExpenseRule = vi.fn(async () => ruleRow);
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { createExpenseRule },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.createRule({
        amount: "89.90",
        categoryId,
        description: "Internet da loja",
        endsOn: "2027-06-30",
        frequency: "weekly",
        organizationId: "requested-org",
        payee: "Provedor Rápido",
        startsOn: "2026-09-28",
      })
    ).resolves.toEqual(ruleModel);
    expect(createExpenseRule).toHaveBeenCalledWith({}, identity, {
      amount: "89.90",
      categoryId,
      description: "Internet da loja",
      endsOn: "2027-06-30",
      frequency: "weekly",
      payee: "Provedor Rápido",
      requestId: expect.stringMatching(requestIdPattern),
      startsOn: "2026-09-28",
    });
  });

  it("creates a rule with no end date and no payee as null in both", async () => {
    const createExpenseRule = vi.fn(async () => ({
      ...ruleRow,
      endsOn: null,
      payee: null,
    }));
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { createExpenseRule },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.createRule({
        amount: "89.90",
        categoryId,
        description: "Internet da loja",
        frequency: "weekly",
        organizationId: "requested-org",
        startsOn: "2026-09-28",
      })
    ).resolves.toEqual({ ...ruleModel, endsOn: null, payee: null });
    expect(createExpenseRule).toHaveBeenCalledWith({}, identity, {
      amount: "89.90",
      categoryId,
      description: "Internet da loja",
      endsOn: null,
      frequency: "weekly",
      payee: null,
      requestId: expect.stringMatching(requestIdPattern),
      startsOn: "2026-09-28",
    });
  });

  it.each([true, false])(
    "edits with every field the form sent and says changed=%s",
    async (changed) => {
      const updateExpenseRule = vi.fn(async () => ({
        changed,
        rule: { ...ruleRow, version: 3 },
      }));
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { updateExpenseRule },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(client.expense.updateRule(editedRule)).resolves.toEqual({
        changed,
        rule: { ...ruleModel, version: 3 },
      });
      expect(updateExpenseRule).toHaveBeenCalledWith({}, identity, {
        amount: "89.90",
        categoryId,
        description: "Internet da loja",
        endsOn: "2027-06-30",
        expectedVersion: 2,
        id: ruleId,
        payee: "Provedor Rápido",
        requestId: expect.stringMatching(requestIdPattern),
      });
    }
  );

  it("sends no end date and no payee when the form left them empty", async () => {
    const updateExpenseRule = vi.fn(async () => ({
      changed: true,
      rule: { ...ruleRow, endsOn: null, payee: null },
    }));
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { updateExpenseRule },
        withTenantRequestContext: tenantStub(),
      })
    );

    await expect(
      client.expense.updateRule({
        ...editedRule,
        endsOn: undefined,
        payee: undefined,
      })
    ).resolves.toMatchObject({ rule: { endsOn: null, payee: null } });
    expect(updateExpenseRule).toHaveBeenCalledWith(
      {},
      identity,
      expect.objectContaining({ endsOn: null, payee: null })
    );
  });

  it.each([true, false])(
    "pauses with the version and ID sent, shows the rule paused and says changed=%s",
    async (changed) => {
      const archiveExpenseRule = vi.fn(async () => ({
        changed,
        rule: { ...ruleRow, archivedAt, version: 3 },
      }));
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { archiveExpenseRule },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.expense.archiveRule({
          expectedVersion: 2,
          id: ruleId,
          organizationId: "requested-org",
        })
      ).resolves.toEqual({
        changed,
        rule: {
          ...ruleModel,
          archivedAt: "2026-10-13T08:15:00.000Z",
          status: "archived",
          version: 3,
        },
      });
      expect(archiveExpenseRule).toHaveBeenCalledWith({}, identity, {
        expectedVersion: 2,
        id: ruleId,
        requestId: expect.stringMatching(requestIdPattern),
      });
    }
  );

  it.each([true, false])(
    "restores with the version and ID sent, shows the rule active again and says changed=%s",
    async (changed) => {
      const restoreExpenseRule = vi.fn(async () => ({
        changed,
        rule: { ...ruleRow, version: 4 },
      }));
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { restoreExpenseRule },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.expense.restoreRule({
          expectedVersion: 3,
          id: ruleId,
          organizationId: "requested-org",
        })
      ).resolves.toEqual({
        changed,
        rule: { ...ruleModel, version: 4 },
      });
      expect(restoreExpenseRule).toHaveBeenCalledWith({}, identity, {
        expectedVersion: 3,
        id: ruleId,
        requestId: expect.stringMatching(requestIdPattern),
      });
    }
  );

  it.each(["archived", "all"])(
    "lists the %s rules in the order given, with the frequency and the end of each",
    async (status) => {
      const listExpenseRules = vi.fn(async () => [
        {
          ...ruleRow,
          archivedAt,
          endsOn: null,
          frequency: "yearly",
          generatedCount: 0,
          id: otherRuleId,
          nextOccurrenceOn: null,
          payee: null,
          startsOn: "2026-01-15",
          version: 5,
        },
        { ...ruleRow, frequency: "monthly" },
      ]);
      const client = createRpcClient(
        createRpcRouter({
          expenseRepository: { listExpenseRules },
          withTenantRequestContext: tenantStub(),
        })
      );

      await expect(
        client.expense.listRules({ organizationId, status })
      ).resolves.toEqual({
        rules: [
          {
            ...ruleModel,
            archivedAt: "2026-10-13T08:15:00.000Z",
            endsOn: null,
            frequency: "yearly",
            generatedCount: 0,
            id: otherRuleId,
            nextOccurrenceOn: null,
            payee: null,
            startsOn: "2026-01-15",
            status: "archived",
            version: 5,
          },
          { ...ruleModel, frequency: "monthly" },
        ],
      });
      expect(listExpenseRules).toHaveBeenCalledWith({}, identity, { status });
    }
  );

  it("refuses a member without the capability with FORBIDDEN and no reason, touching no rule", async () => {
    const createExpenseRule = vi.fn(async () => ruleRow);
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: { createExpenseRule },
        withTenantRequestContext: () =>
          Promise.reject(new TenantAuthorizationError("capability_denied")),
      })
    );

    const refusal = await client.expense
      .createRule({
        amount: "89.90",
        categoryId,
        description: "Internet da loja",
        frequency: "weekly",
        organizationId: "requested-org",
        startsOn: "2026-09-28",
      })
      .catch((error: unknown) => error);

    expect(refusal).toMatchObject({ code: "FORBIDDEN", status: 403 });
    expect((refusal as { data?: unknown }).data).toBeUndefined();
    expect(createExpenseRule).not.toHaveBeenCalled();
  });

  it("opens every rule operation under expense:create for the organization the screen named", async () => {
    const calls: TenantCall[] = [];
    const change = { changed: true, rule: ruleRow };
    const client = createRpcClient(
      createRpcRouter({
        expenseRepository: {
          archiveExpenseRule: vi.fn(async () => change),
          createExpenseRule: vi.fn(async () => ruleRow),
          listExpenseRules: vi.fn(async () => []),
          restoreExpenseRule: vi.fn(async () => change),
          updateExpenseRule: vi.fn(async () => change),
        },
        withTenantRequestContext: tenantStub(calls),
      })
    );
    const target = {
      expectedVersion: 1,
      id: ruleId,
      organizationId: "requested-org",
    };

    await client.expense.createRule({
      amount: "1.00",
      categoryId,
      description: "x",
      frequency: "monthly",
      organizationId: "requested-org",
      startsOn: "2026-10-01",
    });
    await client.expense.updateRule(editedRule);
    await client.expense.archiveRule(target);
    await client.expense.restoreRule(target);
    await client.expense.listRules({ organizationId: "requested-org" });

    expect(calls).toEqual(
      Array.from({ length: 5 }, () => ({
        capability: "expense:create",
        requestedOrganizationId: "requested-org",
      }))
    );
  });
});
