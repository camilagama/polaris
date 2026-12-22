import type { createDatabase } from "@polaris/db/client";
import {
  createInitialOrganizationInDatabase,
  InitialOrganizationRepositoryError,
} from "@polaris/db/organization-repository";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CreateInitialOrganizationInput,
  createInitialOrganization,
} from "./create-initial-organization";

vi.mock("@polaris/db/organization-repository", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@polaris/db/organization-repository")
  >()),
  createInitialOrganizationInDatabase: vi.fn(),
}));

/** What the use case hands to the writer of the database, and what it makes of the writer's answer. */

const writer = vi.mocked(createInitialOrganizationInDatabase);
const database = {} as ReturnType<typeof createDatabase>["db"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-/;
const saved = { created: true, organization: { id: "org-1" } } as Awaited<
  ReturnType<typeof createInitialOrganizationInDatabase>
>;

const input: CreateInitialOrganizationInput = {
  authenticatedUserId: "verified-user",
  name: "  Loja da Ana  ",
  requestId: "0199c2d0-0000-7000-8000-0000000000a1",
  timezone: "america/sao_paulo",
};

beforeEach(() => {
  writer.mockResolvedValue(saved);
});

afterEach(() => {
  writer.mockReset();
});

const handed = () => writer.mock.calls.map(([, value]) => value);

describe("what reaches the writer", () => {
  it("is the session's user, the trimmed name, the canonical time zone and the request", async () => {
    await expect(createInitialOrganization(database, input)).resolves.toBe(
      saved
    );

    expect(handed()).toEqual([
      {
        id: expect.stringMatching(UUID),
        name: "Loja da Ana",
        requestId: "0199c2d0-0000-7000-8000-0000000000a1",
        timezone: "America/Sao_Paulo",
        userId: "verified-user",
      },
    ]);
  });

  it("names each new store with its own ID", async () => {
    await createInitialOrganization(database, input);
    await createInitialOrganization(database, input);

    const [first, second] = handed();
    expect(first?.id).not.toBe(second?.id);
  });
});

async function failureOf(cause: unknown) {
  writer.mockRejectedValue(cause);
  return await createInitialOrganization(database, input).then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error
  );
}

describe("what the writer refuses or fails at", () => {
  it("comes out under the writer's code, keeping the writer's error as the cause", async () => {
    const refusal = new InitialOrganizationRepositoryError(
      "organization_limit_reached"
    );

    const error = await failureOf(refusal);

    expect(error).toMatchObject({
      code: "organization_limit_reached",
      name: "CreateInitialOrganizationError",
    });
    // the server log walks the causes to the SQLSTATE of the database
    expect((error as Error).cause).toBe(refusal);
  });

  it("is rethrown as it is when it is not one of the writer's refusals", async () => {
    const outage = new Error("connection refused");

    await expect(failureOf(outage)).resolves.toBe(outage);
  });
});
