import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createClientErrorLog } from "../observability/client-error-log";

const baseURL = "https://polaris.example.invalid";
const PATH = "/api/client-errors";
const MINUTE_MS = 60_000;

const validEvent = {
  errorName: "TypeError",
  frames: ["sale-form-model-AAAAAAAA.js:10:5"],
  kind: "error",
  release: "abcdef1",
  routeId: "sale",
  v: 1,
} as const;

function setup() {
  const logs = [
    vi.spyOn(console, "error").mockImplementation(() => undefined),
    vi.spyOn(console, "info").mockImplementation(() => undefined),
    vi.spyOn(console, "log").mockImplementation(() => undefined),
    vi.spyOn(console, "warn").mockImplementation(() => undefined),
  ];
  const clock = { now: Date.UTC(2026, 9, 28, 12, 0, 10) };
  const app = createServerApp({
    clientErrorRoutes: { log: createClientErrorLog(() => clock.now) },
  });
  const env = {
    BETTER_AUTH_BASE_URL: baseURL,
    BETTER_AUTH_SECRET: "a".repeat(32),
    CLIENT_ERROR_RATE_LIMIT: {
      limit: () => Promise.resolve({ success: true }),
    },
    CLIENT_ERRORS_ENABLED: "1",
  } as unknown as WorkerBindings;
  const post = (body: string, headers: Record<string, string> = {}) =>
    app.request(
      PATH,
      {
        body,
        duplex: "half",
        headers: {
          "cf-connecting-ip": "203.0.113.9",
          "content-type": "application/json",
          origin: baseURL,
          ...headers,
        },
        method: "POST",
      } as RequestInit,
      env
    );
  const lineOf = async (event: string) => {
    clock.now += MINUTE_MS;
    await post(JSON.stringify(validEvent));
    return logs
      .flatMap((spy) =>
        spy.mock.calls.map(([entry]) => entry as Record<string, unknown>)
      )
      .filter((line) => line.event === event);
  };
  return { app, env, lineOf, post };
}

describe("POST /api/client-errors: what each refusal is counted as", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts an event whose list of frames is empty", async () => {
    const { post } = setup();

    const response = await post(JSON.stringify({ ...validEvent, frames: [] }));

    expect(response.status).toBe(204);
  });

  it("counts a Content-Length that is not a number as bad_request, and as nothing else", async () => {
    const { lineOf, post } = setup();

    const response = await post(JSON.stringify(validEvent), {
      "content-length": "12abc",
    });

    expect(response.status).toBe(400);
    const [line] = await lineOf("client_error_refused");
    expect(line).toMatchObject({ bad_request: 1 });
    expect(line).not.toHaveProperty("unsupported");
    expect(line).not.toHaveProperty("too_large");
  });

  it("counts a compressed body as unsupported, and as nothing else", async () => {
    const { lineOf, post } = setup();

    const response = await post(JSON.stringify(validEvent), {
      "content-encoding": "gzip",
    });

    expect(response.status).toBe(415);
    const [line] = await lineOf("client_error_refused");
    expect(line).toMatchObject({ unsupported: 1 });
    expect(line).not.toHaveProperty("too_large");
    expect(line).not.toHaveProperty("bad_request");
  });

  it("counts a string with a question mark and no parameter as an invalid event, not as personal data", async () => {
    const { lineOf, post } = setup();

    const response = await post(
      JSON.stringify({ ...validEvent, routeId: "/vendas?" })
    );

    expect(response.status).toBe(400);
    const [refused] = await lineOf("client_error_refused");
    expect(refused).toMatchObject({ bad_request: 1 });
    expect(await lineOf("client_error_pii_suspected")).toEqual([]);
  });

  it("counts a request with no address behind the edge as limiter_unavailable and lets the event through", async () => {
    const { app, env, lineOf } = setup();

    const response = await app.request(
      PATH,
      {
        body: JSON.stringify(validEvent),
        duplex: "half",
        headers: { "content-type": "application/json", origin: baseURL },
        method: "POST",
      } as RequestInit,
      env
    );

    expect(response.status).toBe(204);
    const [line] = await lineOf("client_error_refused");
    expect(line).toMatchObject({ limiter_unavailable: 1 });
  });
});
