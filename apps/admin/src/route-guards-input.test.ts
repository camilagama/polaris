import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AdminEnv } from "./app";
import { readBody, UUID } from "./route-guards";

const ID = "0199a0a0-0000-7000-8000-0000000000a1";

async function bodyOf(init: RequestInit): Promise<unknown> {
  const app = new Hono<AdminEnv>();
  app.post("/", async (context) =>
    context.json({ body: await readBody(context) })
  );
  const response = await app.request("/", { method: "POST", ...init });
  const answer = (await response.json()) as { body: unknown };
  return answer.body;
}

const json = (body: string): RequestInit => ({
  body,
  headers: { "content-type": "application/json" },
});

describe("an ID in a path", () => {
  it("is the whole UUID, with nothing before or after it", () => {
    expect(UUID.test(ID)).toBe(true);
    expect(UUID.test(`x${ID}`)).toBe(false);
    expect(UUID.test(`${ID}x`)).toBe(false);
  });
});

describe("a request body", () => {
  it("is nothing when the request names no content type", async () => {
    expect(await bodyOf({})).toBeNull();
  });

  it("is nothing when the JSON is a list", async () => {
    expect(await bodyOf(json("[1]"))).toBeNull();
  });

  it("is nothing when the JSON is cut short", async () => {
    expect(await bodyOf(json('{"minutes":'))).toBeNull();
  });
});
