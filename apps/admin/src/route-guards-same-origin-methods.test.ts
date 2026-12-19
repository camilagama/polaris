import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AdminEnv } from "./app";
import { sameOrigin } from "./route-guards";

const SITE = "https://admin.example.test";
const METHODS = ["PUT", "PATCH", "DELETE"] as const;

function appWithGuard() {
  const app = new Hono<AdminEnv>();
  app.use("*", sameOrigin);
  app.all("/change", (context) => context.json({ ok: true }));
  return app;
}

function send(method: string, headers: Record<string, string>) {
  return appWithGuard().request(`${SITE}/change`, { headers, method });
}

describe("sameOrigin on PUT, PATCH and DELETE", () => {
  it.each(METHODS)("%s without Origin is refused", async (method) => {
    const response = await send(method, {});

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden" });
  });

  it.each(METHODS)(
    "%s with another site's Origin is refused",
    async (method) => {
      const response = await send(method, {
        origin: "https://evil.example.test",
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "forbidden" });
    }
  );

  it.each(METHODS)(
    "%s with this site's Origin and a request from this site passes",
    async (method) => {
      const response = await send(method, {
        origin: SITE,
        "sec-fetch-site": "same-origin",
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    }
  );
});
