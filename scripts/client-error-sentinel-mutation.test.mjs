import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { run } from "./client-error-sentinel.mjs";

const SCRIPT = fileURLToPath(
  new URL("./client-error-sentinel.mjs", import.meta.url)
);
const NOW = Date.parse("2026-10-28T15:00:00Z");
const MINUTE = 60_000;
const RELEASE = "a1b2c3d4e5f6";
const FINGERPRINT = "0000000000000001";
const ENV = {
  CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  CLOUDFLARE_API_TOKEN: "token-de-teste",
};
// one Node child per test; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;

let dir;
let seen;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sentinel-mutation-"));
  seen = path.join(dir, "seen.csv");
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { force: true, recursive: true });
});

const line = (at, fields = {}) => ({
  event: "client_error",
  fingerprint: FINGERPRINT,
  release: RELEASE,
  timestamp: at,
  ...fields,
});

const api =
  (lines, signals = []) =>
  (_url, init) => {
    signals.push(init.signal);
    const name = JSON.parse(init.body).parameters.filters.find(
      (filter) => filter.key === "event"
    ).value;
    const events = lines
      .filter((entry) => entry.event === name)
      .map(({ timestamp, ...source }) => ({ source, timestamp }));
    return Promise.resolve({
      json: () => Promise.resolve({ result: { events: { events } } }),
      status: 200,
    });
  };

const sentinel = (lines, { now = NOW, signals } = {}) =>
  run({
    argv: [
      "--release",
      RELEASE,
      "--prev-release",
      "0f9e8d7c6b5a",
      "--seen",
      seen,
      "--service",
      "polaris-web-staging",
    ],
    env: ENV,
    fetchImpl: api(lines, signals),
    now,
  });

describe("the watermark of lines that share an instant", () => {
  it("does not count them again after an answer that brought fewer of them", async () => {
    const same = line(NOW - MINUTE);

    await sentinel([same, same, same, same]);
    await sentinel([same]);
    const { output } = await sentinel([same, same, same, same]);

    expect(output.wake).toBe(false);
    const row = readFileSync(seen, "utf8")
      .split("\n")
      .find((entry) => entry.startsWith(FINGERPRINT));
    expect(row.endsWith(",2026-10-28T14:59~4")).toBe(true);
  });
});

describe("the state of an announced signature", () => {
  it("keeps the instant of the first announcement when it wakes again for a spike", async () => {
    const burst = (at, count) =>
      Array.from({ length: count }, (_, index) => line(at - index));

    await sentinel(burst(NOW - MINUTE, 5));
    const later = NOW + 24 * 60 * MINUTE;
    const { output } = await sentinel(burst(later - MINUTE, 25), {
      now: later,
    });

    expect(output.signatures.map((signature) => signature.reason)).toEqual([
      "spike",
    ]);
    const row = readFileSync(seen, "utf8")
      .split("\n")
      .find((entry) => entry.startsWith(FINGERPRINT));
    const [, , , announced, lastWake] = row.split(",");
    expect(announced).toBe("2026-10-28T15:00:00.000Z");
    expect(lastWake).toBe("2026-10-29T15:00:00.000Z");
  });
});

describe("a failure while the rules run", () => {
  it("exits with a code that is not success and leaves the state alone", async () => {
    // a minute out of the range of Date is only the way to make the rules throw
    const { code, output } = await sentinel([
      line(NOW - MINUTE, {
        count: 1,
        event: "client_error_count",
        minute: 1e20,
      }),
    ]);

    expect(code).toBe(5);
    expect(output).toEqual({ reason: "evaluation failed", wake: false });
    expect(existsSync(seen)).toBe(false);
  });
});

describe("the deadline of the telemetry queries", () => {
  it("is 20 seconds for each of the two", async () => {
    const deadline = new AbortController().signal;
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline);
    const signals = [];

    await sentinel([], { signals });

    expect(timeout.mock.calls).toEqual([[20_000], [20_000]]);
    expect(signals).toEqual([deadline, deadline]);
  });
});

describe("the command the cron runs", () => {
  it(
    "prints the verdict as one JSON line and leaves with its exit code",
    () => {
      const child = spawnSync(process.execPath, [SCRIPT], {
        encoding: "utf8",
        env: {},
      });

      expect(child.status).toBe(2);
      expect(JSON.parse(child.stdout)).toEqual({
        reason: "--release is required",
        wake: false,
      });
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
