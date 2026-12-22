import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "../rpc/router";
import { RPC_BODY_MAX_BYTES } from "./rpc-body-limit";

const baseURL = "https://polaris.example.invalid";

const bindings: WorkerBindings = {
  BETTER_AUTH_BASE_URL: baseURL,
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
};

function post(body: string, headers: Record<string, string> = {}) {
  const app = createServerApp({
    rpcRouter: createRpcRouter({
      withTenantRequestContext: (() =>
        Promise.resolve({ categories: [] })) as never,
    }),
  });
  return app.request(
    "/rpc/category/create",
    {
      body,
      headers: {
        "cf-connecting-ip": "203.0.113.9",
        "content-type": "application/json",
        origin: baseURL,
        ...headers,
      },
      method: "POST",
    },
    bindings
  );
}

function payloadLines(calls: unknown[][]) {
  return calls
    .map(([entry]) => entry as Record<string, unknown>)
    .filter((entry) => entry.event === "rpc_payload_too_large");
}

describe("what the /rpc body limit logs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [400, { "content-length": "12abc" }],
    [415, { "content-encoding": "gzip" }],
  ])("writes no line for the %i", async (status, headers) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const response = await post("{}", headers);

    expect(response.status).toBe(status);
    expect(payloadLines(warn.mock.calls)).toEqual([]);
  });

  it("names, in the line of a 413, the request id the response carries", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const response = await post("{}", {
      "content-length": String(RPC_BODY_MAX_BYTES + 1),
    });

    expect(response.status).toBe(413);
    const requestId = response.headers.get("x-request-id");
    expect(requestId).toEqual(expect.any(String));
    expect(payloadLines(warn.mock.calls)).toEqual([
      expect.objectContaining({ requestId }),
    ]);
  });
});
