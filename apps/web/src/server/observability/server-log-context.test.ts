import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerEnv } from "../environment";
import {
  logServerError,
  logServerErrorFromContext,
  logServerEvent,
} from "./server-log";

type Line = Record<string, unknown>;

function spyConsole() {
  return {
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
    info: vi.spyOn(console, "info").mockImplementation(() => undefined),
    log: vi.spyOn(console, "log").mockImplementation(() => undefined),
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
  };
}

function only(spy: ReturnType<typeof vi.spyOn>): Line {
  expect(spy).toHaveBeenCalledOnce();
  return spy.mock.calls[0]?.[0] as Line;
}

async function throughRoute(
  handler: (context: Parameters<typeof logServerEvent>[1]) => void
) {
  const app = new Hono<ServerEnv>();
  app.use("*", async (context, next) => {
    context.set("requestId", "req-42");
    await next();
  });
  app.post("/items/:id", (context) => {
    handler(context);
    return context.body(null, 204);
  });
  await app.request("/items/abc?secret=1", { method: "POST" });
}

describe("logServerError fields", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("carries the request, the route, the method and the status as given", () => {
    const spies = spyConsole();

    logServerError({
      error: new Error("x"),
      extra: { reason: "from_caller" },
      method: "PUT",
      requestId: "req-7",
      route: "/rpc/stock/adjust",
      status: 503,
    });

    expect(only(spies.error)).toMatchObject({
      event: "server_error",
      httpStatus: 503,
      method: "PUT",
      reason: "from_caller",
      requestId: "req-7",
      route: "/rpc/stock/adjust",
    });
  });
});

describe("logServerErrorFromContext", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs the route pattern, never the URL, with the method, the request id and the status", async () => {
    const spies = spyConsole();

    await throughRoute((context) => {
      logServerErrorFromContext(context, new TypeError("boom"), 502);
    });

    const line = only(spies.error);
    expect(line).toMatchObject({
      errorClass: "TypeError",
      event: "server_error",
      httpStatus: 502,
      method: "POST",
      requestId: "req-42",
      route: "/items/:id",
    });
    expect(JSON.stringify(line)).not.toContain("secret=1");
  });

  it("logs the error it was given", async () => {
    const spies = spyConsole();

    await throughRoute((context) => {
      logServerErrorFromContext(context, new RangeError("boom"), 500);
    });

    expect(only(spies.error).errorClass).toBe("RangeError");
  });
});

describe("logServerEvent", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes a warn line with the fields given and the request's own method, id and route", async () => {
    const spies = spyConsole();

    await throughRoute((context) => {
      logServerEvent("something_odd", context, { reason: "why" });
    });

    expect(only(spies.warn)).toMatchObject({
      event: "something_odd",
      level: "warn",
      method: "POST",
      reason: "why",
      requestId: "req-42",
      route: "/items/:id",
    });
    expect(spies.info).not.toHaveBeenCalled();
  });

  it("does not let a field of the caller replace the method, the request id or the route", async () => {
    const spies = spyConsole();

    await throughRoute((context) => {
      logServerEvent("something_odd", context, {
        method: "FAKE",
        requestId: "fake-id",
        route: "/fake",
      });
    });

    expect(only(spies.warn)).toMatchObject({
      method: "POST",
      requestId: "req-42",
      route: "/items/:id",
    });
  });

  it("names the route unknown when the router throws while looking for it", () => {
    const spies = spyConsole();
    const bare = {
      get: () => "req-1",
      req: { method: "GET" },
    } as unknown as Parameters<typeof logServerEvent>[1];

    logServerEvent("something_odd", bare);

    expect(only(spies.warn)).toMatchObject({ route: "unknown" });
  });
});
