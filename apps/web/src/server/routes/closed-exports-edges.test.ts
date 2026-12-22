import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerEnv, WorkerBindings } from "../environment";
import { TenantRequestContextError } from "../request-context-error";
import { createClosedExportRoutes } from "./closed-exports";

const exportId = "0199c2d0-0000-7000-8000-0000000000aa";
const file = {
  name: "polaris-dados-2026-10-17.zip",
  sizeBytes: 4,
  storageKey: `exports/v1/org_1/${exportId}/polaris-dados-2026-10-17.zip`,
};
const good = `/api/closed-exports/${exportId}/files/1`;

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

function build(input: {
  authenticated?: () => Promise<unknown>;
  bucketGet: (key: string) => Promise<unknown>;
}) {
  const routes = createClosedExportRoutes({
    getClosedDataExportDownload: (() => Promise.resolve(file)) as never,
    withAuthenticatedRequestContext: ((request: {
      operation: (database: unknown, session: unknown) => Promise<unknown>;
    }) =>
      input.authenticated
        ? input.authenticated()
        : request.operation({}, { user: { id: "user_1" } })) as never,
  });
  const app = new Hono<ServerEnv>();
  app.use("*", async (context, next) => {
    context.set("requestId", "req-1");
    await next();
  });
  app.route("/", routes);
  const bindings = {
    MEDIA_BUCKET: { get: vi.fn(input.bucketGet) },
  } as unknown as WorkerBindings;
  return {
    bucket: bindings.MEDIA_BUCKET as unknown as {
      get: ReturnType<typeof vi.fn>;
    },
    get: (path: string) =>
      app.fetch(
        new Request(`https://polaris.example.invalid${path}`),
        bindings
      ),
  };
}

const present = () =>
  Promise.resolve({
    body: new Response(new Uint8Array([80, 75, 3, 4])).body,
    size: 4,
  });

describe("the closed organization export download: what it reads and what it logs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the object by the storage key of the copy, not by its file name", async () => {
    const t = build({ bucketGet: present });

    const response = await t.get(good);

    expect(response.status).toBe(200);
    expect(t.bucket.get).toHaveBeenCalledTimes(1);
    expect(t.bucket.get).toHaveBeenCalledWith(file.storageKey);
  });

  it("logs data_export_object_missing, with the request, when the copy is ready and its object is gone", async () => {
    const logs = spyLogs();
    const t = build({ bucketGet: () => Promise.resolve(null) });

    const response = await t.get(good);

    expect(response.status).toBe(404);
    expect(linesOf(logs, "data_export_object_missing")).toHaveLength(1);
    expect(linesOf(logs, "data_export_object_missing")[0]).toMatchObject({
      requestId: "req-1",
    });
  });

  it("logs a refusal of the request context only when it is an unavailable authentication (503)", async () => {
    const logs = spyLogs();

    const unavailable = await build({
      authenticated: () =>
        Promise.reject(
          new TenantRequestContextError("authentication_unavailable")
        ),
      bucketGet: present,
    }).get(good);

    expect(unavailable.status).toBe(503);
    expect(linesOf(logs, "server_error")).toHaveLength(1);
    expect(linesOf(logs, "server_error")[0]).toMatchObject({ httpStatus: 503 });

    for (const spy of logs) {
      spy.mockClear();
    }
    const noSession = await build({
      authenticated: () =>
        Promise.reject(new TenantRequestContextError("session_required")),
      bucketGet: present,
    }).get(good);

    expect(noSession.status).toBe(401);
    expect(linesOf(logs, "server_error")).toEqual([]);
  });
});
