import { TenantAuthorizationError } from "@polaris/db/tenant-transaction";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { ServerEnv, WorkerBindings } from "../environment";
import { createDataExportRoutes } from "./data-exports";

const exportId = "0199c2d0-0000-7000-8000-0000000000aa";

function download(refusal: TenantAuthorizationError) {
  const app = new Hono<ServerEnv>();
  app.use("*", async (context, next) => {
    context.set("requestId", "req-1");
    await next();
  });
  app.route(
    "/",
    createDataExportRoutes({
      withTenantRequestContext: (() => Promise.reject(refusal)) as never,
    })
  );
  return app.fetch(
    new Request(
      `https://polaris.example.invalid/api/data-exports/${exportId}/files/1?organizationId=org_1`
    ),
    { MEDIA_BUCKET: {} } as unknown as WorkerBindings
  );
}

describe("the data export download refused by the tenant authorization", () => {
  it.each([
    ["capability_denied", "forbidden"],
    ["tenant_access_denied", "tenant_access_denied"],
  ] as const)("answers %s with 403 and the code %s", async (cause, code) => {
    const response = await download(new TenantAuthorizationError(cause));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: { code },
      requestId: "req-1",
    });
  });
});
