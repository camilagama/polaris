import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerEnv } from "../environment";
import { requestIdMiddleware } from "./request-id";
import { routeTimingMiddleware } from "./route-timing";

function timedEvents(spies: { mock: { calls: unknown[][] } }[]) {
  return spies
    .flatMap((spy) => spy.mock.calls.map(([entry]) => entry))
    .filter(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        (entry as { event?: string }).event === "http_request_timed"
    ) as Record<string, unknown>[];
}

describe("the outcome of a timed request", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls the first client error, 400, a rejection and not a success", async () => {
    const spies = (["error", "info", "log", "warn"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined)
    );
    const app = new Hono<ServerEnv>();
    app.use("*", requestIdMiddleware);
    app.use("*", routeTimingMiddleware);
    app.post("/rpc/sale/confirm", (context) =>
      context.json({ error: "bad" }, 400)
    );

    const response = await app.request("/rpc/sale/confirm", { method: "POST" });

    expect(response.status).toBe(400);
    const events = timedEvents(spies);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      httpStatus: 400,
      outcome: "rejected",
      route: "/rpc/sale/confirm",
    });
  });
});
