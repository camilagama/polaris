import { describe, expect, it, vi } from "vitest";
import {
  listOperationalIncidents,
  readOperationalIncident,
  retryDeadLetter,
} from "./admin-incident-repository";
import type { AdminQueryable } from "./platform-principal-repository";

const INCIDENT = "0199a0a0-0000-7000-8000-0000000000a1";
const EVENT = "0199a0a0-0000-7000-8000-0000000000b2";
const PRINCIPAL = "0199a0a0-0000-7000-8000-000000000001";

describe("no statement of the incidents can be answered from a cache", () => {
  it.each<[string, (client: AdminQueryable) => Promise<unknown>]>([
    [
      "the list",
      (client) => listOperationalIncidents(client, { after: null, limit: 25 }),
    ],
    [
      "one incident",
      (client) =>
        readOperationalIncident(client, INCIDENT, { after: null, limit: 25 }),
    ],
    [
      "the retry, which writes",
      (client) => retryDeadLetter(client, PRINCIPAL, INCIDENT, EVENT),
    ],
  ])("%s reads the clock", async (_name, run) => {
    const query = vi.fn((_text: string, _values: unknown[]) =>
      Promise.resolve({ rows: [{ result: { result: "retried" } }] })
    );

    await run({ query } as unknown as AdminQueryable);

    expect(query.mock.calls[0]?.[0]).toContain(
      "pg_catalog.clock_timestamp() AS at"
    );
  });
});
