import type { PlatformCapability } from "@polaris/domain/admin/platform-capabilities";
import { Hono, type MiddlewareHandler } from "hono";
import { describe, expect, it, vi } from "vitest";
import { accessLogRoutes } from "./access-log-routes";
import type { AdminEnv } from "./app";
import { incidentRoutes } from "./incident-routes";

const ADMIN = "https://admin.example.invalid";
const OTHER = "https://evil.example.invalid";
const incidentId = "0199a0a0-0000-7000-8000-0000000000a1";
const eventId = "0199a0a0-0000-7000-8000-0000000000b2";

const grantAll =
  (_capability: PlatformCapability): MiddlewareHandler<AdminEnv> =>
  async (_context, next) => {
    await next();
  };

/**
 * The router with no sibling mounted before it: in the app, another router's `use("*")` also covers the paths
 * mounted after it, which would hide a router that lost its own check.
 */
function alone(routes: Hono<AdminEnv>) {
  const app = new Hono<AdminEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { id: "operator-1" } as never);
    await next();
  });
  app.route("/", routes);
  return (path: string, origin: string, body: unknown) =>
    app.request(`${ADMIN}${path}`, {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", origin },
      method: "POST",
    });
}

function accessLog() {
  const dependency = vi.fn(() =>
    Promise.resolve({ entries: [], next: null, result: "ok" as const })
  );
  const send = alone(accessLogRoutes({ read: dependency }, grantAll, vi.fn()));
  return {
    dependency,
    post: (origin: string) =>
      send("/access-log/read", origin, {
        from: "2026-10-01T00:00:00.000Z",
        legalReference: "1234567-42.2026.8.26.0100",
        to: "2026-10-08T00:00:00.000Z",
        user: "user-1",
      }),
  };
}

function incidentRetry() {
  const dependency = vi.fn(() => Promise.resolve("retried" as const));
  const send = alone(
    incidentRoutes(
      { detail: vi.fn(), list: vi.fn(), retry: dependency },
      grantAll,
      vi.fn()
    )
  );
  return {
    dependency,
    post: (origin: string) =>
      send(
        `/operational-incidents/${incidentId}/events/${eventId}/retry`,
        origin,
        {}
      ),
  };
}

describe.each([
  { router: "the access log", setup: accessLog },
  { router: "the incidents", setup: incidentRetry },
])("$router router mounted alone", ({ setup }) => {
  it("refuses a POST of another origin without calling the dependency", async () => {
    const { dependency, post } = setup();

    const response = await post(OTHER);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden" });
    expect(dependency).not.toHaveBeenCalled();
  });

  it("lets a POST of the Admin's own origin through", async () => {
    const { dependency, post } = setup();

    const response = await post(ADMIN);

    expect(response.status).toBe(200);
    expect(dependency).toHaveBeenCalledOnce();
  });
});
