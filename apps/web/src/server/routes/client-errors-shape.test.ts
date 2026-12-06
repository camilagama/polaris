import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createClientErrorLog } from "../observability/client-error-log";

/**
 * The shape check of `POST /api/client-errors`, in front of the redaction net: a body that is not one flat object of
 * at most 16 keys, each a string, a number or a list of at most 3 strings, is a 400 counted as `bad_request` and
 * the net never reads it; the same body at the edge of the limits is read by the net, and a string that looks like
 * personal data is counted as `pii_suspected` instead. The log is the real one with a clock of its own; the console
 * is a spy.
 */
const baseURL = "https://polaris.example.invalid";
const PATH = "/api/client-errors";
const MINUTE_MS = 60_000;
const EMAIL = "maria@example.com";

const validEvent = {
  errorName: "TypeError",
  frames: ["sale-form-model-AAAAAAAA.js:10:5"],
  kind: "error",
  release: "abcdef1",
  routeId: "sale",
  v: 1,
} as const;

function spyLogs() {
  return [
    vi.spyOn(console, "error").mockImplementation(() => undefined),
    vi.spyOn(console, "info").mockImplementation(() => undefined),
    vi.spyOn(console, "log").mockImplementation(() => undefined),
    vi.spyOn(console, "warn").mockImplementation(() => undefined),
  ];
}

function setup() {
  const logs = spyLogs();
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
  const send = (body: unknown) =>
    app.request(
      PATH,
      {
        body: JSON.stringify(body),
        duplex: "half",
        headers: {
          "cf-connecting-ip": "203.0.113.9",
          "content-type": "application/json",
          origin: baseURL,
        },
        method: "POST",
      } as RequestInit,
      env
    );
  /** The lines of the minute that has just ended, which leave with the first request of the next one. */
  const counts = async () => {
    clock.now += MINUTE_MS;
    await send(validEvent);
    const lines = logs.flatMap((spy) =>
      spy.mock.calls.map(([entry]) => entry as Record<string, unknown>)
    );
    const named = (event: string) =>
      lines.filter((line) => line.event === event);
    return {
      pii: named("client_error_pii_suspected"),
      refused: named("client_error_refused"),
    };
  };
  return { counts, send };
}

const keys = (count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [`k${index}`, index])
  );

describe("POST /api/client-errors: the shape in front of the redaction net", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers 400 to a body that is JSON null or has a null in it, and counts them as bad requests", async () => {
    const { counts, send } = setup();

    const statuses = [
      (await send(null)).status,
      (await send({ ...validEvent, boundary: null })).status,
    ];

    expect(statuses).toEqual([400, 400]);
    const { pii, refused } = await counts();
    expect(pii).toEqual([]);
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ bad_request: 2 });
  });

  it("never lets the net read a body that breaks the shape, even with a string that looks like an e-mail in it", async () => {
    const { counts, send } = setup();

    const statuses = [
      (await send({ ...keys(16), release: EMAIL })).status,
      (await send({ ...validEvent, frames: ["a", "b", "c", EMAIL] })).status,
      (await send({ ...validEvent, flag: true, release: EMAIL })).status,
    ];

    expect(statuses).toEqual([400, 400, 400]);
    const { pii, refused } = await counts();
    expect(pii).toEqual([]);
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ bad_request: 3 });
  });

  it("lets the net read a body of exactly 16 keys and one of exactly 3 items", async () => {
    const { counts, send } = setup();

    const statuses = [
      (await send({ ...keys(15), release: EMAIL })).status,
      (await send({ ...validEvent, frames: ["a", "b", EMAIL] })).status,
    ];

    expect(statuses).toEqual([400, 400]);
    const { pii, refused } = await counts();
    expect(pii).toHaveLength(1);
    expect(pii[0]).toMatchObject({ count: 2 });
    expect(refused).toEqual([]);
  });

  it("accepts an event with the three positions the client may send", async () => {
    const { send } = setup();

    const response = await send({
      ...validEvent,
      frames: [
        "sale-form-model-AAAAAAAA.js:10:5",
        "second-model-BBBBBBBB.js:6:7",
        "third-model-CCCCCCCC.js:8:9",
      ],
    });

    expect(response.status).toBe(204);
  });
});
