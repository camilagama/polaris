import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { ServerEnv } from "../environment";
import { requestIdMiddleware } from "./request-id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const lower = "5f0f3a0e-9d63-4d7b-8a93-6f9a1f0f3a0e";

function createApp() {
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.get("/", (context) =>
    context.json({ requestId: context.get("requestId") })
  );
  app.get("/fetched", () => {
    const response = new Response("payload", { status: 202 });
    Object.defineProperty(response.headers, "set", {
      value: () => {
        throw new TypeError("immutable");
      },
    });
    return response;
  });
  return app;
}

async function requestWith(header: string) {
  const response = await createApp().request("/", {
    headers: { "X-Request-Id": header },
  });
  const body = (await response.json()) as { requestId: string };
  return { body, header: response.headers.get("X-Request-Id") };
}

describe("the request id the client supplies", () => {
  it("keeps a UUID written in capitals, in lower case", async () => {
    const { body, header } = await requestWith(lower.toUpperCase());

    expect(body.requestId).toBe(lower);
    expect(header).toBe(lower);
  });

  it.each([`zz${lower}`, `a${lower.toUpperCase()}`, `x${lower}`])(
    "replaces %j: a UUID with something in front is not a UUID",
    async (supplied) => {
      const { body, header } = await requestWith(supplied);

      expect(body.requestId).toMatch(UUID);
      expect(body.requestId).not.toContain(lower);
      expect(header).toBe(body.requestId);
    }
  );
});

describe("a Response with headers that cannot be changed", () => {
  it("is marked with the request id and keeps its status and its body", async () => {
    const response = await createApp().request("/fetched");

    expect(response.headers.get("X-Request-Id")).toMatch(UUID);
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("payload");
  });
});
