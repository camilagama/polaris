import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AdminEnv } from "./app";
import { sameOrigin } from "./route-guards";

const ADMIN = "https://admin.example.invalid";

function guardedApp() {
  const app = new Hono<AdminEnv>();
  app.use("*", sameOrigin);
  app.post("/change", (context) => context.json({ ok: true }));
  app.get("/read", (context) => context.json({ ok: true }));
  return app;
}

function post(headers: Record<string, string>) {
  return guardedApp().request(`${ADMIN}/change`, { headers, method: "POST" });
}

describe("sameOrigin", () => {
  it("refuses a POST without an Origin header", async () => {
    const response = await post({});

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden" });
  });

  it("refuses a POST without Origin even when Sec-Fetch-Site says same-origin", async () => {
    const response = await post({ "sec-fetch-site": "same-origin" });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden" });
  });

  it.each([
    { "sec-fetch-site": "same-origin" },
    { "sec-fetch-site": "cross-site" },
    {},
  ])(
    "refuses a POST whose Origin is another site, with headers %o",
    async (extra) => {
      const response = await post({
        origin: "https://evil.example.invalid",
        ...extra,
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "forbidden" });
    }
  );

  it.each(["same-site", "cross-site"])(
    "refuses a POST from the Admin's own Origin when Sec-Fetch-Site is %s",
    async (site) => {
      const response = await post({ origin: ADMIN, "sec-fetch-site": site });

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "forbidden" });
    }
  );

  it.each(["same-origin", "none"])(
    "lets a POST from the Admin's own Origin through when Sec-Fetch-Site is %s",
    async (site) => {
      const response = await post({ origin: ADMIN, "sec-fetch-site": site });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    }
  );

  it("lets a POST from the Admin's own Origin through when the browser sends no Sec-Fetch-Site", async () => {
    const response = await post({ origin: ADMIN });

    expect(response.status).toBe(200);
  });

  it("lets a GET without an Origin header through", async () => {
    const response = await guardedApp().request(`${ADMIN}/read`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});
