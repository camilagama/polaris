import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createUnsubscribeToken, TIPS_STOP_PATH } from "./unsubscribe-token";

/** What whoever operates the app reads in the log of the page that stops the tips. */

const SECRET = "u".repeat(40);
const USER = "Kq3vXbX0f1Lr9sTzUa2W";

type Entry = Record<string, unknown>;

let entries: Entry[];

beforeEach(() => {
  entries = [];
  for (const method of ["error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation((entry: unknown) => {
      if (typeof entry === "object" && entry !== null) {
        entries.push(entry as Entry);
      }
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

const logged = (event: string) =>
  entries.filter((entry) => entry.event === event);

const limiterSaying = (success: boolean) => ({
  limit: () => Promise.resolve({ success }),
});

function setup(
  overrides: {
    [K in keyof WorkerBindings]?: WorkerBindings[K] | undefined;
  } = {},
  writer: {
    close?: () => Promise<void>;
    record?: () => Promise<void>;
  } = {}
) {
  const env = {
    BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
    BETTER_AUTH_SECRET: "a".repeat(40),
    BILLING_HYPERDRIVE: {
      connectionString: "postgresql://billing.test.invalid/neondb",
    },
    TIPS_STOP_RATE_LIMIT: limiterSaying(true),
    UNSUBSCRIBE_TOKEN_SECRET: SECRET,
    ...overrides,
  } as WorkerBindings;
  const app = createServerApp({
    tipsStopRoutes: {
      createWriter: () => ({
        close: writer.close ?? (() => Promise.resolve()),
        record: writer.record ?? (() => Promise.resolve()),
      }),
    },
  });
  const background: Promise<unknown>[] = [];
  const call = async (method: "GET" | "POST", token?: string) => {
    const value =
      token ?? (await createUnsubscribeToken({ current: SECRET }, USER));
    return await app.request(
      `${TIPS_STOP_PATH}?t=${encodeURIComponent(value)}`,
      { headers: { "cf-connecting-ip": "203.0.113.7" }, method },
      env,
      {
        passThroughOnException: () => undefined,
        props: {},
        waitUntil: (promise: Promise<unknown>) => {
          background.push(promise);
        },
      }
    );
  };
  return { background, call };
}

const failing = () => Promise.reject(new Error("write failed"));

describe("the outcome of each answer", () => {
  it.each([
    ["the question", "asked", "success", () => setup().call("GET")],
    ["a stop", "recorded", "success", () => setup().call("POST")],
    [
      "a bad token",
      "invalid_token",
      "rejected",
      () => setup().call("GET", "nada"),
    ],
    [
      "a request over the limit",
      "rate_limited",
      "rejected",
      () => setup({ TIPS_STOP_RATE_LIMIT: limiterSaying(false) }).call("GET"),
    ],
    [
      "a write that fails",
      "unavailable",
      "failure",
      () => setup({}, { record: failing }).call("POST"),
    ],
    [
      "no token secret",
      "unavailable",
      "failure",
      () => setup({ UNSUBSCRIBE_TOKEN_SECRET: undefined }).call("GET"),
    ],
    [
      "no billing connection",
      "unavailable",
      "failure",
      () => setup({ BILLING_HYPERDRIVE: undefined }).call("POST"),
    ],
  ])("logs %s once, as %s with a %s", async (_case, reason, outcome, act) => {
    await act();

    expect(logged("tips_stop_answered")).toEqual([
      expect.objectContaining({ outcome, reason }),
    ]);
  });
});

describe("a limiter that is missing or down", () => {
  it("says once per app that the page has no limit", async () => {
    const { call } = setup({ TIPS_STOP_RATE_LIMIT: undefined });

    await call("GET");
    await call("GET");

    expect(logged("rate_limit_binding_missing")).toEqual([
      expect.objectContaining({ scope: "tips-stop-ip" }),
    ]);
  });

  it("lets the request through and logs that the limiter could not count", async () => {
    const { call } = setup({
      TIPS_STOP_RATE_LIMIT: {
        limit: () => Promise.reject(new Error("limiter down")),
      },
    });

    const response = await call("GET");

    expect(response.status).toBe(200);
    const answers = logged("tips_stop_answered");
    expect(answers.map((entry) => entry.reason)).toEqual([
      "limiter_unavailable",
      "asked",
    ]);
    expect(answers[0]?.outcome).toBeUndefined();
  });
});

describe("a stop that could not be written", () => {
  it("logs the class of the fault, its SQLSTATE and the request", async () => {
    const fault = Object.assign(new TypeError("broken"), { code: "08006" });
    const { call } = setup({}, { record: () => Promise.reject(fault) });

    const response = await call("POST");

    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(logged("tips_stop_write_failed")).toEqual([
      expect.objectContaining({
        errorClass: "TypeError",
        requestId: response.headers.get("x-request-id"),
        sqlState: "08006",
      }),
    ]);
  });

  it("does not leave a failed close as a failed background task", async () => {
    const { background, call } = setup({}, { close: failing });

    const response = await call("POST");

    expect(response.status).toBe(200);
    expect(background).toHaveLength(1);
    await expect(Promise.all(background)).resolves.toBeDefined();
  });
});
