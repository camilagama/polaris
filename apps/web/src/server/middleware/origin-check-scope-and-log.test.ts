import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerEnv, WorkerBindings } from "../environment";
import { TIPS_STOP_PATH } from "../tips-stop/unsubscribe-token";
import { originCheckMiddleware } from "./origin-check";
import { requestIdMiddleware } from "./request-id";

const baseURL = "https://polaris.example.invalid";

function createApp() {
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.use("/api/*", originCheckMiddleware);
  app.all("/api/*", (context) => context.json({ reached: true }));
  return app;
}

function post(headers: Record<string, string>, env: Partial<WorkerBindings>) {
  return createApp().request(
    "/api/products/x/media",
    { body: "{}", headers, method: "POST" },
    env
  );
}

describe("the origin check outside the one exempt path", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    `${TIPS_STOP_PATH}/extra`,
    `${TIPS_STOP_PATH}-extra`,
    `${TIPS_STOP_PATH}2`,
  ])(
    "refuses a POST with no Origin to %s: only the exact path is exempt",
    async (path) => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const response = await createApp().request(
        path,
        { body: "List-Unsubscribe=One-Click", method: "POST" },
        { BETTER_AUTH_BASE_URL: baseURL }
      );

      expect(response.status).toBe(403);
    }
  );

  it("lets a POST with no Origin through on the exact exempt path", async () => {
    const response = await createApp().request(
      TIPS_STOP_PATH,
      { body: "List-Unsubscribe=One-Click", method: "POST" },
      { BETTER_AUTH_BASE_URL: baseURL }
    );

    expect(response.status).toBe(200);
  });
});

describe("a missing or unreadable application origin", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["absent", {}],
    ["empty", { BETTER_AUTH_BASE_URL: "" }],
    ["not a URL", { BETTER_AUTH_BASE_URL: "polaris" }],
  ])(
    "refuses a request the browser vouches as same-origin when the base URL is %s",
    async (_name, env) => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);

      const response = await post({ "sec-fetch-site": "same-origin" }, env);

      expect(response.status).toBe(403);
    }
  );

  it.each([
    [{ BETTER_AUTH_BASE_URL: baseURL }, true],
    [{}, false],
  ])(
    "logs whether the origin is configured: %j says %s",
    async (env, configured) => {
      const warn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);

      await post({ origin: "https://evil.example" }, env);

      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0]?.[0]).toMatchObject({
        event: "request_origin_rejected",
        expectedOriginConfigured: configured,
        originPresent: true,
      });
    }
  );
});
