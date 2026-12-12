import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import type { ServerEnv } from "../environment";
import { requestIdMiddleware } from "../middleware/request-id";
import { createMediaRoutes, type MediaRouteDependencies } from "./media";

const organizationId = "org-one";
const productId = "0199c2d0-0000-7000-8000-000000000001";
const assetId = "0199c2d0-0000-7000-8000-000000000003";
const orderUrl = `https://polaris.example.invalid/api/products/${productId}/media/order`;
const MAX_BYTES = 4096;
const bindings: ServerEnv["Bindings"] = {
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  IMAGES: {} as never,
};

function createApp() {
  const identity = {
    capability: "product:update",
    organizationId,
    role: "owner",
    userId: "verified-session-user",
  };
  const dependencies = {
    reorderProductMedia: vi.fn(() => Promise.resolve([])),
    withTenantRequestContext: vi.fn(
      ({
        operation,
      }: {
        operation: (
          transaction: unknown,
          identity: unknown
        ) => Promise<unknown>;
      }) => operation({}, identity)
    ),
  };
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.route(
    "/",
    createMediaRoutes(dependencies as unknown as MediaRouteDependencies)
  );
  return { app, dependencies };
}

function paddedOrderBody(byteLength: number): string {
  const json = JSON.stringify({ assetIds: [assetId] });
  return json + " ".repeat(byteLength - json.length);
}

function orderRequest(body: string, contentLength?: number | string): Request {
  const headers: Record<string, string> = {
    "x-organization-id": organizationId,
  };
  if (contentLength !== undefined) {
    headers["content-length"] = String(contentLength);
  }
  return new Request(orderUrl, { body, headers, method: "PUT" });
}

describe("media order body cap", () => {
  it("accepts a body of exactly 4096 bytes without a declared length", async () => {
    const { app, dependencies } = createApp();
    const body = paddedOrderBody(MAX_BYTES);
    expect(new TextEncoder().encode(body).byteLength).toBe(MAX_BYTES);

    const response = await app.fetch(orderRequest(body), bindings);

    expect(response.status).toBe(200);
    expect(dependencies.reorderProductMedia).toHaveBeenCalledTimes(1);
  });

  it("refuses a valid JSON body of 4097 bytes without a declared length", async () => {
    const { app, dependencies } = createApp();
    const body = paddedOrderBody(MAX_BYTES + 1);

    const response = await app.fetch(orderRequest(body), bindings);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "invalid_media_upload_request" },
    });
    expect(dependencies.withTenantRequestContext).not.toHaveBeenCalled();
    expect(dependencies.reorderProductMedia).not.toHaveBeenCalled();
  });

  it("counts bytes, not characters, when the body has multibyte text", async () => {
    const { app, dependencies } = createApp();
    const base = JSON.stringify({ assetIds: [assetId], note: "" });
    const multibyte = Math.floor((MAX_BYTES + 1 - base.length) / 2);
    const body =
      JSON.stringify({ assetIds: [assetId], note: "é".repeat(multibyte) }) +
      " ".repeat(MAX_BYTES + 1 - base.length - multibyte * 2);
    expect(new TextEncoder().encode(body).byteLength).toBe(MAX_BYTES + 1);
    expect(body.length).toBeLessThan(MAX_BYTES);

    const response = await app.fetch(orderRequest(body), bindings);

    expect(response.status).toBe(400);
    expect(dependencies.withTenantRequestContext).not.toHaveBeenCalled();
    expect(dependencies.reorderProductMedia).not.toHaveBeenCalled();
  });

  it("refuses a non-numeric declared length before reading the body", async () => {
    const { app, dependencies } = createApp();
    const request = orderRequest(paddedOrderBody(100), "abc");
    const readBody = vi.spyOn(request, "text");

    const response = await app.fetch(request, bindings);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "invalid_media_upload_request" },
    });
    expect(readBody).not.toHaveBeenCalled();
    expect(dependencies.withTenantRequestContext).not.toHaveBeenCalled();
    expect(dependencies.reorderProductMedia).not.toHaveBeenCalled();
  });

  it("refuses a declared length of 4097 before reading the body", async () => {
    const { app, dependencies } = createApp();
    const request = orderRequest(paddedOrderBody(100), MAX_BYTES + 1);
    const readBody = vi.spyOn(request, "text");

    const response = await app.fetch(request, bindings);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "invalid_media_upload_request" },
    });
    expect(readBody).not.toHaveBeenCalled();
    expect(dependencies.withTenantRequestContext).not.toHaveBeenCalled();
    expect(dependencies.reorderProductMedia).not.toHaveBeenCalled();
  });

  it("accepts a declared length of 4096 with a body of 4096 bytes", async () => {
    const { app, dependencies } = createApp();

    const response = await app.fetch(
      orderRequest(paddedOrderBody(MAX_BYTES), MAX_BYTES),
      bindings
    );

    expect(response.status).toBe(200);
    expect(dependencies.reorderProductMedia).toHaveBeenCalledTimes(1);
  });
});
