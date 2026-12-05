import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "../rpc/router";
import { RPC_BODY_MAX_BYTES } from "./rpc-body-limit";

const baseURL = "https://polaris.example.invalid";
const KIB = 1024;
const MIB = 1024 * KIB;

function setup() {
  const reached = vi.fn(() => Promise.resolve({ categories: [] }));
  const app = createServerApp({
    rpcRouter: createRpcRouter({ withTenantRequestContext: reached as never }),
  });
  const env: WorkerBindings = {
    BETTER_AUTH_BASE_URL: baseURL,
    BETTER_AUTH_SECRET: "a".repeat(32),
    HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  };
  return (body: BodyInit, declared: number) =>
    app.request(
      "/rpc/category/create",
      {
        body,
        duplex: "half",
        headers: {
          "cf-connecting-ip": "203.0.113.9",
          "content-length": String(declared),
          "content-type": "application/json",
          origin: baseURL,
        },
        method: "POST",
      } as RequestInit,
      env
    );
}

/** A body of `bytes` bytes in chunks, as a client that sends more than it declared. */
function chunked(bytes: number) {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= bytes) {
        controller.close();
        return;
      }
      const size = Math.min(32 * KIB, bytes - sent);
      sent += size;
      controller.enqueue(new Uint8Array(size).fill(32));
    },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the band of the declared size, in the line of a 413", () => {
  it.each([
    ["one byte over the ceiling", RPC_BODY_MAX_BYTES + 1, "up_to_1MiB"],
    ["exactly 1 MiB", MIB, "up_to_1MiB"],
    ["one byte over 1 MiB", MIB + 1, "up_to_8MiB"],
    ["exactly 8 MiB", 8 * MIB, "up_to_8MiB"],
    ["one byte over 8 MiB", 8 * MIB + 1, "up_to_64MiB"],
    ["exactly 64 MiB", 64 * MIB, "up_to_64MiB"],
    ["one byte over 64 MiB", 64 * MIB + 1, "above_64MiB"],
  ])("says %s as %s", async (_name, declared, band) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const response = await setup()("{}", declared);

    expect(response.status).toBe(413);
    const lines = warn.mock.calls
      .map(([entry]) => entry as Record<string, unknown>)
      .filter((entry) => entry.event === "rpc_payload_too_large");
    expect(lines).toEqual([
      expect.objectContaining({ cut: "declared", declared: band }),
    ]);
  });

  it("says a body that declared exactly the ceiling and sent more as within the limit", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const response = await setup()(
      chunked(RPC_BODY_MAX_BYTES + 1),
      RPC_BODY_MAX_BYTES
    );

    expect(response.status).toBe(413);
    const lines = warn.mock.calls
      .map(([entry]) => entry as Record<string, unknown>)
      .filter((entry) => entry.event === "rpc_payload_too_large");
    expect(lines).toEqual([
      expect.objectContaining({ cut: "stream", declared: "within_limit" }),
    ]);
  });
});
