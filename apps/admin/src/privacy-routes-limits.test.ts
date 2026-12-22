import {
  InvalidSupportRequestError,
  TenantAccessDeniedError,
} from "@polaris/domain/admin/support-access";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminEnv } from "./app";
import { type PrivacyDependencies, privacyRoutes } from "./privacy-routes";

const ORIGIN = "https://admin.example.invalid";
const caseId = "0199a0a0-0000-7000-8000-0000000000c1";
const openBody = {
  channel: "email",
  organizationId: "org-1",
  reason: "Pedido de privacidade de cliente",
  requesterKind: "data_subject",
  requestType: "deletion",
};

function setup(overrides: Partial<PrivacyDependencies> = {}) {
  const none = () => Promise.resolve(null);
  const calls: PrivacyDependencies = {
    action: vi.fn(none),
    decision: vi.fn(none),
    detail: vi.fn(none),
    identity: vi.fn(none),
    list: vi.fn(() => Promise.resolve({ cases: [], next: null })),
    open: vi.fn(() => Promise.resolve({ id: caseId })),
    resolve: vi.fn(none),
    role: vi.fn(none),
    scope: vi.fn(none),
    ...overrides,
  };
  const report = vi.fn();
  const app = new Hono<AdminEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { id: "operator-1" } as never);
    await next();
  });
  app.route(
    "/",
    privacyRoutes(
      calls,
      () => async (_context, next) => {
        await next();
      },
      report
    )
  );
  const get = (path: string) => app.request(`${ORIGIN}${path}`);
  const post = (path: string, body: unknown) =>
    app.request(`${ORIGIN}${path}`, {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", origin: ORIGIN },
      method: "POST",
    });
  return { calls, get, post, report };
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-22T12:00:00.000Z"),
    toFake: ["Date"],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the list", () => {
  it("has 25 cases a page unless asked, and takes 50 at most", async () => {
    const { calls, get } = setup();
    expect((await get("/privacy-cases")).status).toBe(200);
    expect((await get("/privacy-cases?limit=50")).status).toBe(200);
    expect(vi.mocked(calls.list).mock.calls.map(([input]) => input)).toEqual([
      { after: null, filter: null, limit: 25 },
      { after: null, filter: null, limit: 50 },
    ]);
  });
});

describe("opening a case", () => {
  it("takes the instant it arrived with or without milliseconds", async () => {
    const { calls, post } = setup();
    const response = await post("/privacy-cases", {
      ...openBody,
      receivedAt: "2026-12-20T10:00:00Z",
    });
    expect(response.status).toBe(201);
    expect(calls.open).toHaveBeenCalledWith(
      "operator-1",
      expect.objectContaining({
        receivedAt: new Date("2026-12-20T10:00:00.000Z"),
      }),
      undefined
    );
  });

  it("refuses an instant that does not say its time zone", async () => {
    const { calls, post } = setup();
    const response = await post("/privacy-cases", {
      ...openBody,
      receivedAt: "2026-12-20T10:00:00",
    });
    expect(response.status).toBe(400);
    expect(calls.open).not.toHaveBeenCalled();
  });

  it("takes a store ID of 128 characters and refuses a longer one or one with a control character", async () => {
    const { calls, post } = setup();
    const status = async (organizationId: string) =>
      (await post("/privacy-cases", { ...openBody, organizationId })).status;
    expect(await status("o".repeat(128))).toBe(201);
    expect(await status("o".repeat(129))).toBe(400);
    expect(await status("org\u00001")).toBe(400);
    expect(calls.open).toHaveBeenCalledTimes(1);
  });

  it("answers not found for a store that does not exist", async () => {
    const { post } = setup({
      open: () =>
        Promise.reject(
          new InvalidSupportRequestError("unknown_organization" as never)
        ),
    });
    const response = await post("/privacy-cases", openBody);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "unknown_organization" });
  });
});

describe("a step on a case that does not exist", () => {
  it.each([
    ["role", { role: "controller" }],
    ["scope", { categories: ["account"] }],
    ["decision", { decision: "accept" }],
    ["resolve", { resolution: "Encaminhado" }],
  ])("answers %s as not found", async (step, body) => {
    const { post } = setup();
    const response = await post(`/privacy-cases/${caseId}/${step}`, body);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  });
});

describe("resolving", () => {
  it("takes a null resolution as none", async () => {
    const { calls, post } = setup();
    await post(`/privacy-cases/${caseId}/resolve`, { resolution: null });
    expect(calls.resolve).toHaveBeenCalledWith(
      "operator-1",
      caseId,
      null,
      undefined
    );
  });
});

describe("a refused access to a store", () => {
  it("is logged with the route, without the case ID", async () => {
    const { get, report } = setup({
      detail: () => Promise.reject(new TenantAccessDeniedError()),
    });
    expect((await get(`/privacy-cases/${caseId}`)).status).toBe(403);
    expect(report.mock.calls).toEqual([
      ["tenant_access_denied", { route: "/privacy-cases/:id" }],
    ]);
  });
});
