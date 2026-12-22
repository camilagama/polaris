import {
  InvalidSupportRequestError,
  type SupportRefusalCode,
} from "@polaris/domain/admin/support-access";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AdminEnv } from "./app";
import {
  type ProviderCommandDependencies,
  providerCommandRoutes,
} from "./provider-command-routes";

const ORIGIN = "https://admin.example.invalid";
const CASE_ID = "0199a0a0-0000-7000-8000-0000000000c1";
const body = {
  commandId: "0199a0a0-0000-7000-8000-0000000000d1",
  expectedAmount: "24.90",
  reason: "Cliente pediu",
};

function setup(refund?: ProviderCommandDependencies["refund"]) {
  const calls = vi.fn(
    refund ??
      (() =>
        Promise.resolve({
          outcomeRecorded: true,
          result: "refund_requested" as const,
        }))
  );
  const app = new Hono<AdminEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { id: "operator-1" } as never);
    await next();
  });
  app.route(
    "/",
    providerCommandRoutes(
      { cancelRenewal: vi.fn(), refund: calls },
      () => async (_context, next) => {
        await next();
      },
      vi.fn()
    )
  );
  const send = (expectedAmount = body.expectedAmount) =>
    app.request(`${ORIGIN}/support-cases/${CASE_ID}/billing/refund`, {
      body: JSON.stringify({ ...body, expectedAmount }),
      headers: { "content-type": "application/json", origin: ORIGIN },
      method: "POST",
    });
  return { calls, send };
}

describe("the amount of a refund", () => {
  it("takes up to nine digits before the cents, and no more", async () => {
    const { calls, send } = setup();
    expect((await send("999999999.99")).status).toBe(200);
    expect((await send("1000000000.00")).status).toBe(400);
    expect(calls).toHaveBeenCalledTimes(1);
  });
});

describe("what the database refuses about the case", () => {
  it.each<[SupportRefusalCode, number, string]>([
    ["unknown_case", 404, "not_found"],
    ["invalid_request", 400, "invalid_request"],
  ])("answers %s with %i", async (code, status, error) => {
    const { send } = setup(() =>
      Promise.reject(new InvalidSupportRequestError(code))
    );
    const response = await send();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
  });
});
