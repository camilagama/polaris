import { describe, expect, it } from "vitest";
import type { WorkerBindings } from "../environment";
import { isEmailPasswordAuthEnabled, withBoundedBody } from "./handler";
import { testPasswordPepper } from "./password-hash-test-support";

const LIMIT = 8 * 1024;
const url = "https://polaris.example.invalid/api/auth/sign-in/email";

function post(body: Uint8Array<ArrayBuffer>, declaredLength?: number): Request {
  return new Request(url, {
    body,
    headers:
      declaredLength === undefined
        ? {}
        : { "content-length": String(declaredLength) },
    method: "POST",
  });
}

function bytes(length: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array(length).fill(120);
}

function streamed(length: number): Request {
  const chunk = bytes(1024);
  let remaining = length;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (remaining <= 0) {
        controller.close();
        return;
      }
      const size = Math.min(chunk.byteLength, remaining);
      controller.enqueue(chunk.subarray(0, size));
      remaining -= size;
    },
  });
  return new Request(url, {
    body,
    duplex: "half",
    method: "POST",
  } as RequestInit);
}

describe("withBoundedBody at the limit of 8 KiB", () => {
  it("lets a declared length of exactly 8 KiB through, with its body whole", async () => {
    const result = await withBoundedBody(post(bytes(LIMIT), LIMIT));

    expect(result).toBeInstanceOf(Request);
    expect((await (result as Request).arrayBuffer()).byteLength).toBe(LIMIT);
  });

  it("refuses a declared length of one byte over with 413 payload_too_large", async () => {
    const result = await withBoundedBody(post(bytes(LIMIT + 1), LIMIT + 1));

    expect(result).toBeInstanceOf(Response);
    const response = result as Response;
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: { code: "payload_too_large" },
    });
  });

  it("refuses a body of one byte over that declared nothing, and keeps one of exactly 8 KiB", async () => {
    const over = await withBoundedBody(streamed(LIMIT + 1));
    expect(over).toBeInstanceOf(Response);
    expect((over as Response).status).toBe(413);

    const exact = await withBoundedBody(streamed(LIMIT));
    expect(exact).toBeInstanceOf(Request);
    expect((await (exact as Request).arrayBuffer()).byteLength).toBe(LIMIT);
  });

  it("answers 400 invalid_request_body, not a 5xx, when the client drops the connection mid-body", async () => {
    let sent = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) {
          controller.error(new Error("connection dropped"));
          return;
        }
        sent = true;
        controller.enqueue(bytes(16));
      },
    });
    const result = await withBoundedBody(
      new Request(url, { body, duplex: "half", method: "POST" } as RequestInit)
    );

    expect(result).toBeInstanceOf(Response);
    const response = result as Response;
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "invalid_request_body" },
    });
  });
});

describe("isEmailPasswordAuthEnabled with blank keys", () => {
  const ready: WorkerBindings = {
    AUTH_EMAIL_FROM: "Polaris <no-reply@example.invalid>",
    AUTH_PASSWORD_PEPPER: testPasswordPepper,
    BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
    BETTER_AUTH_SECRET: "a".repeat(32),
    EMAIL_PASSWORD_AUTH_ENABLED: "true",
    HYPERDRIVE: { connectionString: "postgresql://tenant.invalid/neondb" },
    RESEND_API_KEY: "re_test_only",
  };

  it("is on with the sender and the key filled in", () => {
    expect(isEmailPasswordAuthEnabled(ready)).toBe(true);
  });

  it.each([
    ["RESEND_API_KEY", { RESEND_API_KEY: "   " }],
    ["AUTH_EMAIL_FROM", { AUTH_EMAIL_FROM: "   " }],
  ])("is off when %s is only spaces", (_name, override) => {
    expect(isEmailPasswordAuthEnabled({ ...ready, ...override })).toBe(false);
  });
});
