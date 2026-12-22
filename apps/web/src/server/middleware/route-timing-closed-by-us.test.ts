import { EventEmitter } from "node:events";
import {
  connectionsClosedByUs,
  guardPoolErrors,
} from "@polaris/db/pool-errors";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import type { ServerEnv } from "../environment";
import { requestIdMiddleware } from "./request-id";
import { routeTimingMiddleware } from "./route-timing";

afterEach(() => {
  vi.restoreAllMocks();
});

/** A pool that ends one of its connections itself, and the read of the closed socket that fails after it. */
function closeOneConnectionByUs() {
  const pool = new EventEmitter();
  guardPoolErrors(pool as never);
  const client = Object.assign(new EventEmitter(), {
    end: () => undefined,
  });
  pool.emit("connect", client);
  client.end();
  client.emit("error", new TypeError("This socket has been closed."));
}

it("carries in the event the count of the connections the isolate closed itself", async () => {
  const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.use("*", routeTimingMiddleware);
  app.post("/rpc/sale/confirm", (context) => context.json({ ok: true }));

  closeOneConnectionByUs();
  closeOneConnectionByUs();
  const closed = connectionsClosedByUs();
  await app.request("/rpc/sale/confirm", { method: "POST" });

  const [event] = info.mock.calls
    .map(([entry]) => entry as Record<string, unknown>)
    .filter((entry) => entry.event === "http_request_timed");
  expect(closed).toBeGreaterThanOrEqual(2);
  expect(event).toBeDefined();
  expect(
    (event?.isolate as { closedByUs: number } | undefined)?.closedByUs
  ).toBe(closed);
});
