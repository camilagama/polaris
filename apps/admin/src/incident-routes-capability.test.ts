import type { PlatformCapability } from "@polaris/domain/admin/platform-capabilities";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AdminEnv } from "./app";
import { incidentRoutes } from "./incident-routes";

const ADMIN = "https://admin.example.invalid";
const incidentId = "0199a0a0-0000-7000-8000-0000000000a1";
const eventId = "0199a0a0-0000-7000-8000-0000000000b2";

describe("retrying a dead event", () => {
  it("is allowed to a role that holds only operational_incident:retry", async () => {
    const held: PlatformCapability = "operational_incident:retry";
    const retry = vi.fn(() => Promise.resolve("retried" as const));
    const app = new Hono<AdminEnv>();
    app.use("*", async (context, next) => {
      context.set("principal", { id: "operator-1" } as never);
      await next();
    });
    app.route(
      "/",
      incidentRoutes(
        { detail: vi.fn(), list: vi.fn(), retry },
        (capability) => async (context, next) => {
          if (capability !== held) {
            return context.json({ error: "forbidden" }, 403);
          }
          await next();
        },
        vi.fn()
      )
    );

    const response = await app.request(
      `${ADMIN}/operational-incidents/${incidentId}/events/${eventId}/retry`,
      {
        body: "{}",
        headers: { "content-type": "application/json", origin: ADMIN },
        method: "POST",
      }
    );

    expect(response.status).toBe(200);
    expect(retry).toHaveBeenCalledOnce();
  });
});
