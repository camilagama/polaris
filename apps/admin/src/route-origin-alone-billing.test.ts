import type { PlatformCapability } from "@polaris/domain/admin/platform-capabilities";
import type { RawRefundWindow } from "@polaris/domain/admin/refund-window";
import { Hono, type MiddlewareHandler } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AdminEnv } from "./app";
import { providerCommandRoutes } from "./provider-command-routes";
import { refundWindowRoutes } from "./refund-window-routes";

const ADMIN = "https://admin.example.invalid";
const OTHER = "https://evil.example.invalid";
const CASE_ID = "0199a0a0-0000-7000-8000-0000000000c1";
const command = {
  commandId: "0199a0a0-0000-7000-8000-0000000000d1",
  reason: "Cliente pediu",
};
const rawWindow: RawRefundWindow = {
  accessEndsAt: null,
  cancelAtPeriodEnd: false,
  currentChargeAmount: null,
  firstChargeAmount: null,
  firstChargeAt: null,
  method: null,
  now: new Date("2026-10-12T12:00:00.000Z"),
  refundRequestedAt: null,
  revokedReason: null,
  revokedThrough: null,
  state: "active",
};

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
    app.request(
      `${ADMIN}${path}`,
      {
        body: JSON.stringify(body),
        headers: { "content-type": "application/json", origin },
        method: "POST",
      },
      {}
    );
}

function cancelRenewal() {
  const dependency = vi.fn(() =>
    Promise.resolve({ outcomeRecorded: true, result: "cancelled" as const })
  );
  const send = alone(
    providerCommandRoutes(
      { cancelRenewal: dependency, refund: vi.fn() },
      grantAll,
      vi.fn()
    )
  );
  return {
    dependency,
    post: (origin: string) =>
      send(`/support-cases/${CASE_ID}/billing/cancel-renewal`, origin, command),
  };
}

function refund() {
  const dependency = vi.fn(() =>
    Promise.resolve({
      outcomeRecorded: true,
      result: "refund_requested" as const,
    })
  );
  const send = alone(
    providerCommandRoutes(
      { cancelRenewal: vi.fn(), refund: dependency },
      grantAll,
      vi.fn()
    )
  );
  return {
    dependency,
    post: (origin: string) =>
      send(`/support-cases/${CASE_ID}/billing/refund`, origin, {
        ...command,
        expectedAmount: "24.90",
      }),
  };
}

function refundWindow() {
  const dependency = vi.fn(() => Promise.resolve(rawWindow));
  const send = alone(
    refundWindowRoutes({ read: dependency }, grantAll, vi.fn())
  );
  return {
    dependency,
    post: (origin: string) =>
      send(`/support-cases/${CASE_ID}/refund-window`, origin, {
        organizationId: "org-1",
      }),
  };
}

describe.each([
  { route: "the renewal cancellation", setup: cancelRenewal },
  { route: "the refund", setup: refund },
  { route: "the refund window", setup: refundWindow },
])("$route, its router mounted alone", ({ setup }) => {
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
