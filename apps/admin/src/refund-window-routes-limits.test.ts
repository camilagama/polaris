import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AdminEnv } from "./app";
import {
  type RefundWindowDependencies,
  refundWindowRoutes,
} from "./refund-window-routes";

const ORIGIN = "https://admin.example.invalid";
const CASE_ID = "0199a0a0-0000-7000-8000-0000000000c1";

function setup(read: RefundWindowDependencies["read"]) {
  const calls = vi.fn(read);
  const report = vi.fn();
  const app = new Hono<AdminEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { id: "operator-1" } as never);
    await next();
  });
  app.route(
    "/",
    refundWindowRoutes(
      { read: calls },
      () => async (_context, next) => {
        await next();
      },
      report
    )
  );
  const send = (organizationId: string) =>
    app.request(`${ORIGIN}/support-cases/${CASE_ID}/refund-window`, {
      body: JSON.stringify({ organizationId }),
      headers: { "content-type": "application/json", origin: ORIGIN },
      method: "POST",
    });
  return { calls, report, send };
}

describe("reading the refund window", () => {
  it("says the deployment is not configured, and writes that in the operator's log", async () => {
    const { report, send } = setup(() =>
      Promise.reject(new Error("admin_not_configured"))
    );
    const response = await send("org-1");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "admin_not_configured" });
    expect(report.mock.calls).toEqual([["admin_not_configured"]]);
  });

  it("takes a store ID of 128 characters, the longest it accepts", async () => {
    const { calls, send } = setup(() =>
      Promise.reject(new Error("admin_not_configured"))
    );
    await send("o".repeat(128));
    expect(calls).toHaveBeenCalledTimes(1);
    expect((await send("o".repeat(129))).status).toBe(400);
    expect(calls).toHaveBeenCalledTimes(1);
  });
});
