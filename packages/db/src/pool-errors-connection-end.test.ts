import { EventEmitter } from "node:events";
import { logger } from "@polaris/observability/logger";
import type { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { guardPoolErrors } from "./pool-errors";

function guardedConnection() {
  const ended = Promise.resolve();
  const end = vi.fn((_callback?: () => void) => ended);
  const client = Object.assign(new EventEmitter(), { end });
  const pool = new EventEmitter();
  guardPoolErrors(pool as unknown as Pool);
  pool.emit("connect", client);
  return { client, end, ended };
}

describe("a connection the guard watches", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // pg-pool removes a client with `end(callback)`; for one released while the pool is ending, that callback is what
  // lets `pool.end()` finish
  it("still ends for real, with the callback the pool gave and the same answer", () => {
    const { client, end, ended } = guardedConnection();
    const callback = () => undefined;

    expect(client.end(callback)).toBe(ended);
    expect(end).toHaveBeenCalledExactlyOnceWith(callback);
    expect(end.mock.contexts[0]).toBe(client);
  });

  it.each([
    ["a TypeError with another message", new TypeError("Cannot read x")],
    [
      "another class with that message",
      new Error("This socket has been closed."),
    ],
  ])(
    "logs %s that arrives while the connection is being ended",
    async (_case, error) => {
      const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
      const { client } = guardedConnection();
      await client.end();

      client.emit("error", error);

      expect(warn).toHaveBeenCalledExactlyOnceWith("database_pool_error", {
        errorClass: error.name,
      });
    }
  );

  it("starts the count of closes of its own at zero in a new isolate", async () => {
    vi.resetModules();
    const fresh = await import("./pool-errors");

    expect(fresh.connectionsClosedByUs()).toBe(0);
  });
});
