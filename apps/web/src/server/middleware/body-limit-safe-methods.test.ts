import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { ServerEnv } from "../environment";
import { createBodyLimitMiddleware } from "./body-limit";
import { requestIdMiddleware } from "./request-id";

function createApp() {
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.use("*", createBodyLimitMiddleware({ maxBytes: 16 }));
  app.all("*", (context) => context.json({ reached: true }));
  return app;
}

describe("the body limit on the methods that carry no body", () => {
  it.each(["GET", "HEAD", "OPTIONS"])(
    "leaves a %s to the handler, whatever Content-Encoding or Content-Length it declares",
    async (method) => {
      const app = createApp();

      const encoded = await app.request("/x", {
        headers: { "content-encoding": "gzip" },
        method,
      });
      const declared = await app.request("/x", {
        headers: { "content-length": "not-a-number" },
        method,
      });

      expect(encoded.status).toBe(200);
      expect(declared.status).toBe(200);
    }
  );

  it("refuses the same headers on a POST, so the pass above is the method's and not the headers'", async () => {
    const app = createApp();

    const encoded = await app.request("/x", {
      body: "{}",
      headers: { "content-encoding": "gzip" },
      method: "POST",
    });
    const declared = await app.request("/x", {
      body: "{}",
      headers: { "content-length": "not-a-number" },
      method: "POST",
    });

    expect(encoded.status).toBe(415);
    expect(declared.status).toBe(400);
  });
});
