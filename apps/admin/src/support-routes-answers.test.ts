import { InvalidSupportRequestError } from "@polaris/domain/admin/support-access";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { AdminEnv } from "./app";
import { type SupportDependencies, supportRoutes } from "./support-routes";

const ADMIN = "https://admin.example.invalid";
const caseId = "0199a0a0-0000-7000-8000-0000000000c1";
const customerId = "0199a0a0-0000-7000-8000-0000000000d1";

/** The router alone, every capability held, with only the dependencies a test gives. */
function setup(dependencies: Partial<SupportDependencies>) {
  const report = vi.fn();
  const app = new Hono<AdminEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { id: "operator-1" } as never);
    await next();
  });
  app.route(
    "/",
    supportRoutes(
      dependencies as SupportDependencies,
      () => async (_context, next) => {
        await next();
      },
      report
    )
  );
  const get = (path: string) => app.request(`${ADMIN}${path}`);
  const post = (path: string, body: string, type = "application/json") =>
    app.request(`${ADMIN}${path}`, {
      body,
      headers: { "content-type": type, origin: ADMIN },
      method: "POST",
    });
  return { get, post, report };
}

describe("the closed cases", () => {
  it("are listed when the screen asks for them", async () => {
    const list = vi.fn(() => Promise.resolve({ cases: [], next: null }));
    const { get } = setup({ list });

    const response = await get("/support-cases?status=closed");

    expect(response.status).toBe(200);
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ status: "closed" }),
      undefined
    );
  });
});

describe("a change sent without a JSON object", () => {
  it("does not close the case", async () => {
    const close = vi.fn();
    const { post } = setup({ close });

    const response = await post(
      `/support-cases/${caseId}/close`,
      "resolution=ok",
      "text/plain"
    );

    expect(response.status).toBe(400);
    expect(close).not.toHaveBeenCalled();
  });

  it("does not give access to the store", async () => {
    const grant = vi.fn();
    const { post } = setup({ grant });

    const response = await post(
      `/support-cases/${caseId}/access`,
      "minutes=60",
      "text/plain"
    );

    expect(response.status).toBe(400);
    expect(grant).not.toHaveBeenCalled();
  });
});

describe("cancelling a purge", () => {
  it("counts an emoji of the reason as one character, as the page does", async () => {
    const cancelPurge = vi.fn(() =>
      Promise.resolve({ changed: true, status: "closed" })
    );
    const { post } = setup({ cancelPurge });

    const response = await post(
      `/support-cases/${caseId}/purge/cancel`,
      JSON.stringify({ organizationId: "org_1", reason: "🙂".repeat(300) })
    );

    expect(response.status).toBe(200);
    expect(cancelPurge).toHaveBeenCalledOnce();
  });
});

describe("the legal holds", () => {
  it("carry the cursor of the next page", async () => {
    const { get } = setup({
      listLegalHolds: () =>
        Promise.resolve({ dueForReview: 0, holds: [], next: caseId }),
    });

    const response = await get("/legal-holds");

    expect(await response.json()).toMatchObject({ next: caseId });
  });
});

describe("revealing a field", () => {
  const path = `/support-cases/${caseId}/customers/${customerId}/reveal`;

  it("names the operator in the log when the hourly limit is reached", async () => {
    const { post, report } = setup({
      reveal: () =>
        Promise.reject(
          new InvalidSupportRequestError("operator_reveal_rate_limited")
        ),
    });

    const response = await post(path, JSON.stringify({ field: "email" }));

    expect(response.status).toBe(429);
    expect(report).toHaveBeenCalledWith("admin_reveal_rate_limited", {
      principal: "operator-1",
    });
  });

  it("does not ask the database for a customer ID that is not a UUID", async () => {
    const reveal = vi.fn();
    const { post } = setup({ reveal });

    const response = await post(
      `/support-cases/${caseId}/customers/nope/reveal`,
      JSON.stringify({ field: "email" })
    );

    expect(response.status).toBe(404);
    expect(reveal).not.toHaveBeenCalled();
  });
});
