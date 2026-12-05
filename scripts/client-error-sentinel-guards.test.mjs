import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  EXIT_API_FAILED,
  EXIT_OK,
  EXIT_USAGE,
  parseArgs,
  parseState,
  run,
} from "./client-error-sentinel.mjs";

const NOW = Date.parse("2026-10-28T15:00:00Z");
const RELEASE = "a1b2c3d4e5f6";
const PREVIOUS = "0f9e8d7c6b5a";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TOKEN = "token-de-teste-que-nao-pode-aparecer";
const MINUTE = 60_000;
const HEADER =
  "fingerprint,first_seen_utc,release,announced_utc,last_wake_utc,buckets";

const fingerprint = (n) => n.toString(16).padStart(16, "0");
const TIE = `${fingerprint(1)}.1.2026-10-28T14:55`;

const errorLine = (n, minutesAgo) => ({
  event: "client_error",
  fingerprint: fingerprint(n),
  kind: "rpc",
  release: RELEASE,
  timestamp: NOW - minutesAgo * MINUTE,
});

const countLine = (n, minutesAgo, count) => {
  const at = NOW - minutesAgo * MINUTE;
  return {
    count,
    event: "client_error_count",
    fingerprint: fingerprint(n),
    minute: new Date(Math.floor(at / MINUTE) * MINUTE).toISOString(),
    timestamp: at,
  };
};

const respond = (events, status = 200) =>
  Promise.resolve({
    json: () => Promise.resolve({ result: { events: { events } } }),
    status,
  });

/** An API that answers every query of the run with the given lines (`source` form, as Cloudflare logs them). */
const fakeApi = (lines, { status = 200, flat = false } = {}) => {
  const calls = [];
  const fetchImpl = (url, init) => {
    const name = JSON.parse(init.body).parameters.filters.find(
      (filter) => filter.key === "event"
    ).value;
    calls.push({ name, url });
    const events = flat
      ? lines
      : lines
          .filter((line) => line.event === name)
          .map(({ timestamp, ...source }) => ({ source, timestamp }));
    return respond(events, status);
  };
  return { calls, fetchImpl };
};

let dir;
let seen;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "sentinel-guards-"));
  seen = join(dir, "vistos.csv");
});

afterEach(() => {
  rmSync(dir, { force: true, recursive: true });
});

const execute = ({ api = fakeApi([]), extra = [], env } = {}) =>
  run({
    argv: [
      "--release",
      RELEASE,
      "--prev-release",
      PREVIOUS,
      "--service",
      "polaris-web-staging",
      "--seen",
      seen,
      ...extra,
    ],
    env: env ?? { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: TOKEN },
    fetchImpl: api.fetchImpl,
    now: NOW,
  });

describe("the watermark lines of the state file", () => {
  it("keeps a watermark with its ties", () => {
    const state = parseState(
      `${HEADER}\n@mark,client_error,1761663300000,${TIE}~2\n`
    );
    expect(state.marks.client_error.at).toBe(1_761_663_300_000);
    expect(state.marks.client_error.ties.get(TIE)).toBe(2);
  });

  it.each([
    ["an id that is not a signature, with a number as count", "ontem~2"],
    ["a good id with a count that is not a number", `${TIE}~abc`],
    ["a good id with a count that is not an integer", `${TIE}~1.5`],
  ])("refuses a tie made of %s", (_, tie) => {
    expect(() =>
      parseState(`${HEADER}\n@mark,client_error,1761663300000,${tie}\n`)
    ).toThrow("invalid watermark");
  });

  it.each([
    ["zero", "0"],
    ["negative", "-5"],
    ["not an integer", "1.5"],
    ["beyond the safe integers", "1e21"],
  ])("refuses a watermark that is %s", (_, at) => {
    expect(() => parseState(`${HEADER}\n@mark,client_error,${at},\n`)).toThrow(
      "invalid watermark"
    );
  });

  it("accepts a watermark of 1 millisecond", () => {
    expect(
      parseState(`${HEADER}\n@mark,client_error_count,1,\n`).marks
        .client_error_count.at
    ).toBe(1);
  });

  it("a @mark line for a name that is not an event is an unknown line, not a watermark", () => {
    expect(() => parseState(`${HEADER}\n@mark,flood,1761663300000,\n`)).toThrow(
      "unknown line"
    );
  });

  it("a @wake line for an event name is an unknown line, not a watermark", () => {
    expect(() =>
      parseState(`${HEADER}\n@wake,client_error,2026-10-28T14:00:00.000Z\n`)
    ).toThrow("unknown line");
  });
});

describe("the repeat count of a line", () => {
  const withCount = (count) => [errorLine(1, 6), countLine(1, 3, count)];

  it("accepts the largest count that is sane", async () => {
    const { output } = await execute({ api: fakeApi(withCount(999_999_999)) });
    expect(output).toMatchObject({ linesIgnoredInvalid: 0, wake: true });
    expect(output.signatures[0].events24h).toBe(1_000_000_000);
  });

  it.each([
    ["zero", 0],
    ["negative", -3],
    ["fractional", 1.5],
    ["one more than the largest", 1_000_000_000],
  ])("discards a count that is %s", async (_, count) => {
    const { output } = await execute({ api: fakeApi(withCount(count)) });
    expect(output).toMatchObject({ linesIgnoredInvalid: 1, wake: false });
  });
});

describe("the answer of the API", () => {
  it("takes 299 as an answer and 300 as a failure", async () => {
    const lines = [errorLine(1, 6), countLine(1, 3, 6)];
    const ok = fakeApi(lines);
    const accepted = await execute({
      api: {
        fetchImpl: async (url, init) => ({
          ...(await ok.fetchImpl(url, init)),
          status: 299,
        }),
      },
    });
    expect(accepted.code).toBe(EXIT_OK);
    expect(accepted.output.wake).toBe(true);
    const refused = await execute({ api: fakeApi(lines, { status: 300 }) });
    expect(refused.code).toBe(EXIT_API_FAILED);
  });

  it.each([
    ["a string", "worker"],
    ["null", null],
  ])(
    "a flat event whose own `source` field is %s is read as the event itself",
    async (_, source) => {
      const flat = Array.from({ length: 5 }, (_unused, i) => ({
        fingerprint: fingerprint(1),
        kind: "rpc",
        release: RELEASE,
        source,
        timestamp: NOW - (i + 1) * MINUTE,
      }));
      const { code, output } = await execute({
        api: fakeApi(flat, { flat: true }),
      });
      expect(code).toBe(EXIT_OK);
      expect(output.wake).toBe(true);
      expect(output.signatures[0].events24h).toBe(5);
    }
  );
});

describe("the arguments and the environment", () => {
  it("an option written without its dashes is refused", () => {
    expect(() =>
      parseArgs([
        "release",
        RELEASE,
        "--prev-release",
        PREVIOUS,
        "--seen",
        "x",
        "--service",
        "s",
      ])
    ).toThrow("argument invalid");
  });

  it("an option that does not exist is refused even with its dashes", () => {
    expect(() =>
      parseArgs([
        "--release",
        RELEASE,
        "--prev-release",
        PREVIOUS,
        "--seen",
        "x",
        "--service",
        "s",
        "--segredo",
        "x",
      ])
    ).toThrow("argument invalid");
  });

  it.each([["0"], ["-1"], ["1.5"]])(
    "--spike-per-hour %s is refused before the API",
    async (value) => {
      const api = fakeApi([]);
      const { code, output } = await execute({
        api,
        extra: ["--spike-per-hour", value],
      });
      expect(code).toBe(EXIT_USAGE);
      expect(output.reason).toBe("--spike-per-hour invalid");
      expect(api.calls).toHaveLength(0);
    }
  );

  it("--spike-per-hour 1 is accepted", async () => {
    const { code } = await execute({ extra: ["--spike-per-hour", "1"] });
    expect(code).toBe(EXIT_OK);
  });

  it.each([
    ["the token", { CLOUDFLARE_ACCOUNT_ID: ACCOUNT }],
    ["the account", { CLOUDFLARE_API_TOKEN: TOKEN }],
  ])("without %s alone it does not call the API", async (_, env) => {
    const api = fakeApi([]);
    const { code, output } = await execute({ api, env });
    expect(code).toBe(EXIT_USAGE);
    expect(output.reason).toContain("are required");
    expect(api.calls).toHaveLength(0);
  });
});
