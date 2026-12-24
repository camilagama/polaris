import { describe, expect, it, vi } from "vitest";
import {
  listOrganizations,
  readActivationFunnel,
  readOrganizationDiagnostics,
} from "./admin-diagnostics-repository";
import type { AdminQueryable } from "./platform-principal-repository";

const ORG = "org_1";
const PRINCIPAL = "0199a0a0-0000-7000-8000-000000000001";

function client(
  answer: (text: string) => Promise<{ rows: Record<string, unknown>[] }>
) {
  const query = vi.fn((text: string, _values: unknown[]) => answer(text));
  return { client: { query } as unknown as AdminQueryable, query };
}

const answering = (result: unknown) =>
  client(() => Promise.resolve({ rows: [{ result }] }));

describe("the function each read of the Admin runs", () => {
  it("lists through the overview, with the search, the size and the cursor", async () => {
    const { client: database, query } = answering({
      next: null,
      organizations: [],
    });

    await listOrganizations(database, { limit: 10 });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining(
        "public.admin_organizations_overview($1, $2, $3)"
      ),
      [null, 10, null]
    );
  });

  it("diagnoses the organization asked for and passes its figures on", async () => {
    const figures = { organization: { id: ORG } };
    const { client: database, query } = answering(figures);

    expect(await readOrganizationDiagnostics(database, ORG)).toBe(figures);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("public.admin_organization_diagnostics($1)"),
      [ORG]
    );
  });
});

describe("the limits of the funnel read", () => {
  it("gives the database 2 s, under the connection's own 5 s", async () => {
    const { client: database, query } = answering({});

    await readActivationFunnel(database, PRINCIPAL, 4);

    expect(query.mock.calls.map(([text]) => text)).toContain(
      "SET LOCAL statement_timeout = 2000"
    );
  });

  it("still says it timed out when the rollback fails too", async () => {
    const { client: database } = client((text) => {
      if (text === "ROLLBACK") {
        return Promise.reject(new Error("connection lost"));
      }
      return text.includes("admin_read_activation_funnel")
        ? Promise.reject(
            Object.assign(new Error("canceled"), { code: "57014" })
          )
        : Promise.resolve({ rows: [] });
    });

    await expect(readActivationFunnel(database, PRINCIPAL, 4)).rejects.toThrow(
      "activation_funnel_timeout"
    );
  });
});
