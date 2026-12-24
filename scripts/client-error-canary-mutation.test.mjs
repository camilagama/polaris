import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { run } from "./client-error-canary.mjs";

const SCRIPT = fileURLToPath(
  new URL("./client-error-canary.mjs", import.meta.url)
);
const RELEASE = "a1b2c3d4e5f6";
const ORIGIN = "https://dash.araute.app";
const SEND = ["--base-url", ORIGIN, "--release", RELEASE];
const CHECK = ["--check", "--service", "polaris-web-staging"];
const ENV = {
  CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  CLOUDFLARE_API_TOKEN: "token-de-teste",
};
// one Node child per test; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;

afterEach(() => {
  vi.restoreAllMocks();
});

const answering = (response) => {
  const calls = [];
  const fetchImpl = (url, init) => {
    calls.push({ init, url });
    return Promise.resolve(response);
  };
  return { calls, fetchImpl };
};

const emptyTelemetry = () =>
  answering({
    json: () => Promise.resolve({ result: { events: { events: [] } } }),
    status: 200,
  });

// The codes are the contract of the runbook with the cron, so they are written out here.
describe("the exit codes the cron reads", () => {
  it("is 6 when the reader is blind", async () => {
    const { fetchImpl } = emptyTelemetry();

    const { code } = await run({ argv: CHECK, env: ENV, fetchImpl });

    expect(code).toBe(6);
  });

  it("is 4 when the route refuses the canary", async () => {
    const { fetchImpl } = answering({ status: 400 });

    const { code } = await run({ argv: SEND, env: {}, fetchImpl });

    expect(code).toBe(4);
  });

  it("is 3 when the API fails", async () => {
    const { fetchImpl } = answering({ status: 500 });

    const { code } = await run({ argv: CHECK, env: ENV, fetchImpl });

    expect(code).toBe(3);
  });
});

describe("sending", () => {
  it("does not take a 200 for the 204 of the route", async () => {
    const { fetchImpl } = answering({ status: 200 });

    const { code, output } = await run({ argv: SEND, env: {}, fetchImpl });

    expect(code).toBe(4);
    expect(output).toMatchObject({ ok: false, status: 200 });
  });

  it("uses only the origin of --base-url, for the address and for the header", async () => {
    const { calls, fetchImpl } = answering({ status: 204 });

    await run({
      argv: ["--base-url", `${ORIGIN}/entrar/`, "--release", RELEASE],
      env: {},
      fetchImpl,
    });

    expect(calls[0].url).toBe(`${ORIGIN}/api/client-errors`);
    expect(calls[0].init.headers.origin).toBe(ORIGIN);
  });

  it("refuses a release longer than the route takes, before any request", async () => {
    const { calls, fetchImpl } = answering({ status: 204 });

    const { code } = await run({
      argv: ["--base-url", ORIGIN, "--release", "a1b2c3d4e5f6a"],
      env: {},
      fetchImpl,
    });

    expect(code).toBe(2);
    expect(calls).toHaveLength(0);
  });
});

describe("a command line cut short or mistyped", () => {
  it.each([
    [[...CHECK, "--since"]],
    [[...CHECK, "--now"]],
    [["check", "--service", "polaris-web-staging", ...SEND]],
  ])("is refused before any request (%j)", async (argv) => {
    const { calls, fetchImpl } = emptyTelemetry();

    const { code, output } = await run({ argv, env: ENV, fetchImpl });

    expect(code).toBe(2);
    expect(output.reason).toContain("argument invalid");
    expect(calls).toHaveLength(0);
  });
});

describe("the query of the check", () => {
  it("asks for at least one line", async () => {
    const { calls, fetchImpl } = emptyTelemetry();

    await run({ argv: CHECK, env: ENV, fetchImpl });

    expect(JSON.parse(calls[0].init.body).limit).toBeGreaterThan(0);
  });

  it("calls an answer that is not JSON a failure of the source, not a blind reader", async () => {
    const { fetchImpl } = answering({
      json: () => Promise.reject(new Error("unexpected token <")),
      status: 200,
    });

    const { code, output } = await run({ argv: CHECK, env: ENV, fetchImpl });

    expect(code).toBe(3);
    expect(output.reason).toBe("source failed: response is not JSON");
  });
});

describe("a server that never answers", () => {
  it.each([
    ["sending", SEND],
    ["checking", CHECK],
  ])("is given up on after 20 seconds when %s", async (_, argv) => {
    const deadline = new AbortController().signal;
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline);
    const { calls, fetchImpl } = answering({ status: 500 });

    await run({ argv, env: ENV, fetchImpl });

    expect(timeout).toHaveBeenCalledWith(20_000);
    expect(calls[0].init.signal).toBe(deadline);
  });
});

describe("the command the cron runs", () => {
  it(
    "prints one JSON line and leaves with its exit code",
    () => {
      const child = spawnSync(process.execPath, [SCRIPT], {
        encoding: "utf8",
        env: {},
      });

      expect(child.status).toBe(2);
      expect(JSON.parse(child.stdout)).toMatchObject({
        ok: false,
        reason: "--base-url is required",
      });
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
