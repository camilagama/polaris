import { afterEach, describe, expect, it } from "vitest";
import { createAuthDatabase, createDatabase } from "./client";

const url = "postgresql://client.invalid/neondb";
const pools: ReturnType<typeof createDatabase>["pool"][] = [];

function settingsOf({ pool }: ReturnType<typeof createDatabase>) {
  pools.push(pool);
  const { connectionString, connectionTimeoutMillis, idleTimeoutMillis, max } =
    pool.options;
  return {
    connectionString,
    connectionTimeoutMillis,
    idleTimeoutMillis,
    max,
  };
}

afterEach(async () => {
  await Promise.all(pools.splice(0).map((pool) => pool.end()));
});

describe("the pool a database is opened with", () => {
  it("goes to the given address, gives up on a connection after 5 s and holds at most 5 when the caller says nothing", () => {
    expect(settingsOf(createDatabase(url))).toEqual({
      connectionString: url,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30_000,
      max: 5,
    });
  });

  it.each([
    ["createDatabase", createDatabase],
    ["createAuthDatabase", createAuthDatabase],
  ])("%s keeps the limits its caller asked for", (_name, create) => {
    const database = create(url, {
      connectionTimeoutMillis: 12_000,
      idleTimeoutMillis: 1000,
      maxConnections: 1,
    });

    expect(settingsOf(database)).toEqual({
      connectionString: url,
      connectionTimeoutMillis: 12_000,
      idleTimeoutMillis: 1000,
      max: 1,
    });
  });
});
