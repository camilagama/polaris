import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import type { createDatabase } from "./client";
import { createInitialOrganizationInDatabase } from "./organization-repository";

type Database = ReturnType<typeof createDatabase>["db"];

const input = {
  id: "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0",
  name: "Loja da Ana",
  requestId: "de305d54-75b4-431b-adb2-eb6b9e546014",
  timezone: "America/Manaus",
  userId: "session-user-17",
};

const row = {
  created: false,
  created_at: new Date("2026-10-08T12:00:00.000Z"),
  currency: "BRL",
  id: input.id,
  name: input.name,
  status: "active",
  timezone: input.timezone,
  updated_at: new Date("2026-10-09T15:30:00.000Z"),
};

function database(answer: () => Promise<{ rows: unknown[] }>) {
  const queries: { params: unknown[]; sql: string }[] = [];
  return {
    database: {
      execute: (query: SQL) => {
        queries.push(new PgDialect().sqlToQuery(query));
        return answer();
      },
    } as unknown as Database,
    queries,
  };
}

const failing = (error: unknown) => database(() => Promise.reject(error));

/** The shape drizzle throws: the driver's error, with its `detail`, as the cause. */
const writerError = (detail: string) =>
  new Error("Failed query", {
    cause: Object.assign(new Error("writer"), { detail }),
  });

describe("the call to the initial organization writer", () => {
  it("sends the five values in the order of the function", async () => {
    const fake = database(() => Promise.resolve({ rows: [row] }));

    await createInitialOrganizationInDatabase(fake.database, input);

    expect(fake.queries).toHaveLength(1);
    expect(fake.queries[0]?.sql).toContain(
      "public.create_initial_organization("
    );
    expect(fake.queries[0]?.params).toEqual([
      input.userId,
      input.id,
      input.name,
      input.timezone,
      input.requestId,
    ]);
  });

  it("answers the row as the writer returned it, with the low-stock warning off", async () => {
    const fake = database(() => Promise.resolve({ rows: [row] }));

    await expect(
      createInitialOrganizationInDatabase(fake.database, input)
    ).resolves.toEqual({
      created: false,
      organization: {
        createdAt: row.created_at,
        currency: "BRL",
        id: input.id,
        lowStockThreshold: null,
        name: input.name,
        status: "active",
        timezone: input.timezone,
        updatedAt: row.updated_at,
      },
    });
  });

  it("fails with organization_insert_failed when the writer answers no row", async () => {
    const fake = database(() => Promise.resolve({ rows: [] }));

    await expect(
      createInitialOrganizationInDatabase(fake.database, input)
    ).rejects.toMatchObject({ code: "organization_insert_failed" });
  });

  it.each([
    "user_not_found",
    "email_not_verified",
    "multiple_existing_organizations",
    "organization_not_available",
    "organization_limit_reached",
    "organization_insert_failed",
    "invalid_user_id",
    "invalid_organization_id",
    "invalid_organization_name",
    "invalid_timezone",
  ])("turns the refusal %s of the writer into its code", async (code) => {
    const fake = failing(writerError(code));

    await expect(
      createInitialOrganizationInDatabase(fake.database, input)
    ).rejects.toMatchObject({ code });
  });

  it("lets any other database error through untouched", async () => {
    const error = writerError("Key (id)=(1) already exists.");
    const fake = failing(error);

    await expect(
      createInitialOrganizationInDatabase(fake.database, input)
    ).rejects.toBe(error);
  });

  it("stops at a cause chain that loops", async () => {
    let reads = 0;
    const error = {
      // a bounded getter: an unguarded walk ends here instead of hanging the run
      get cause(): unknown {
        reads += 1;
        if (reads > 100) {
          throw new Error("cause_chain_walked_forever");
        }
        return error;
      },
    };
    const fake = failing(error);

    await expect(
      createInitialOrganizationInDatabase(fake.database, input)
    ).rejects.toBe(error);
  });
});
