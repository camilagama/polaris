import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerEnv, WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createDataExportRoutes } from "./data-exports";

const exportId = "0199c2d0-0000-7000-8000-0000000000aa";
const organizationId = "org_1";
const file = {
  name: "polaris-dados-2026-10-17.zip",
  sizeBytes: 4,
  storageKey: `exports/v1/${organizationId}/${exportId}/polaris-dados-2026-10-17.zip`,
};
const good = `/api/data-exports/${exportId}/files/1?organizationId=${organizationId}`;

function spyLogs() {
  return [
    vi.spyOn(console, "error").mockImplementation(() => undefined),
    vi.spyOn(console, "info").mockImplementation(() => undefined),
    vi.spyOn(console, "log").mockImplementation(() => undefined),
    vi.spyOn(console, "warn").mockImplementation(() => undefined),
  ];
}

function linesOf(logs: ReturnType<typeof spyLogs>, event: string) {
  return logs
    .flatMap((spy) =>
      spy.mock.calls.map(([entry]) => entry as Record<string, unknown>)
    )
    .filter((line) => line.event === event);
}

function build(bucketGet: (key: string) => Promise<unknown>) {
  const requested: string[] = [];
  const download = vi.fn(() => Promise.resolve(file));
  const routes = createDataExportRoutes({
    getDataExportDownload: download as never,
    withTenantRequestContext: ((
      request: TenantRequestContextInput<unknown>
    ) => {
      requested.push(request.requestedOrganizationId);
      return request.operation({} as never, {
        capability: request.capability,
        organizationId: request.requestedOrganizationId,
        role: "owner",
        userId: "user_1",
      });
    }) as never,
  });
  const app = new Hono<ServerEnv>();
  app.use("*", async (context, next) => {
    context.set("requestId", "req-1");
    await next();
  });
  app.route("/", routes);
  const bucket = { get: vi.fn(bucketGet) };
  const bindings = { MEDIA_BUCKET: bucket } as unknown as WorkerBindings;
  return {
    bucket,
    download,
    get: (path: string) =>
      app.fetch(
        new Request(`https://polaris.example.invalid${path}`),
        bindings
      ),
    requested,
  };
}

const present = () =>
  Promise.resolve({
    body: new Response(new Uint8Array([80, 75, 3, 4])).body,
    size: 4,
  });

describe("the data export download: what it asks, reads and answers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs the request in the organization the caller named, and in no other", async () => {
    const t = build(present);

    expect((await t.get(good)).status).toBe(200);

    expect(t.requested).toEqual([organizationId]);
  });

  it("reads the object by the storage key of the export, not by its file name", async () => {
    const t = build(present);

    await t.get(good);

    expect(t.bucket.get).toHaveBeenCalledTimes(1);
    expect(t.bucket.get).toHaveBeenCalledWith(file.storageKey);
  });

  it("declares the size of the object in the Content-Length", async () => {
    const t = build(present);

    const response = await t.get(good);

    expect(response.headers.get("content-length")).toBe("4");
  });

  it("logs data_export_object_missing, with the request, when the export is ready and its object is gone", async () => {
    const logs = spyLogs();
    const t = build(() => Promise.resolve(null));

    const response = await t.get(good);

    expect(response.status).toBe(404);
    expect(linesOf(logs, "data_export_object_missing")).toHaveLength(1);
    expect(linesOf(logs, "data_export_object_missing")[0]).toMatchObject({
      requestId: "req-1",
    });
  });

  it.each([
    ["a space before it", "%20org_1"],
    ["a space after it", "org_1%20"],
  ])(
    "refuses an organization ID with %s before opening a transaction",
    async (_name, value) => {
      const t = build(present);

      const response = await t.get(
        `/api/data-exports/${exportId}/files/1?organizationId=${value}`
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "organization_id_required" },
      });
      expect(t.requested).toEqual([]);
      expect(t.download).not.toHaveBeenCalled();
    }
  );

  it("accepts the file number 999 and refuses 1000 without opening a transaction", async () => {
    const t = build(present);

    expect(
      (
        await t.get(
          `/api/data-exports/${exportId}/files/999?organizationId=${organizationId}`
        )
      ).status
    ).toBe(200);
    expect(t.requested).toHaveLength(1);

    const tooBig = await t.get(
      `/api/data-exports/${exportId}/files/1000?organizationId=${organizationId}`
    );

    expect(tooBig.status).toBe(404);
    expect(t.requested).toHaveLength(1);
  });
});
