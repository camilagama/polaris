import type { PlatformCapability } from "@polaris/domain/admin/platform-capabilities";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  type AccessLogDependencies,
  accessLogRoutes,
} from "./access-log-routes";
import type { AdminEnv } from "./app";

const ADMIN = "https://admin.example.invalid";
const request = {
  from: "2026-10-01T00:00:00.000Z",
  legalReference: "1234567-42.2026.8.26.0100",
  to: "2026-10-08T00:00:00.000Z",
  user: "user-1",
};

/** The router alone, for a role that holds only `held`. */
function setup(
  read: AccessLogDependencies["read"] = () =>
    Promise.resolve({ entries: [], next: null, result: "ok" })
) {
  const held: PlatformCapability = "access_log:read";
  const report = vi.fn();
  const spy = vi.fn(read);
  const app = new Hono<AdminEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { id: "operator-1" } as never);
    await next();
  });
  app.route(
    "/",
    accessLogRoutes(
      { read: spy },
      (capability) => async (context, next) => {
        if (capability !== held) {
          return context.json({ error: "forbidden" }, 403);
        }
        await next();
      },
      report
    )
  );
  const send = (body: string, type = "application/json") =>
    app.request(`${ADMIN}/access-log/read`, {
      body,
      headers: { "content-type": type, origin: ADMIN },
      method: "POST",
    });
  return { read: spy, report, send };
}

describe("the access log route", () => {
  it("asks for access_log:read and returns the cursor of the next page", async () => {
    const next = { id: "entry-25", occurredAt: "2026-10-02T12:00:00.000Z" };
    const { send } = setup(() =>
      Promise.resolve({ entries: [], next: next as never, result: "ok" })
    );

    const response = await send(JSON.stringify(request));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ entries: [], next });
  });

  it("refuses a body that is not JSON as an invalid request", async () => {
    const { read, send } = setup();

    const response = await send("user=user-1", "text/plain");

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request" });
    expect(read).not.toHaveBeenCalled();
  });

  it("answers 503 and reports when the Admin is not configured", async () => {
    const { report, send } = setup(() =>
      Promise.reject(new Error("admin_not_configured"))
    );

    const response = await send(JSON.stringify(request));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "admin_not_configured" });
    expect(report).toHaveBeenCalledWith("admin_not_configured");
  });

  it("reports the class of an unexpected error", async () => {
    const { report, send } = setup(() => Promise.reject(new TypeError("boom")));

    const response = await send(JSON.stringify(request));

    expect(response.status).toBe(500);
    expect(report).toHaveBeenCalledWith("admin_error", {
      errorClass: "TypeError",
    });
  });
});
