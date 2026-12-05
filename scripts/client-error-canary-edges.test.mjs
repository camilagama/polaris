import { describe, expect, it } from "vitest";
import {
  CANARY_FINGERPRINT,
  EXIT_API_FAILED,
  EXIT_BLIND,
  EXIT_OK,
  EXIT_USAGE,
  run,
} from "./client-error-canary.mjs";

const NOW = Date.parse("2026-11-04T12:00:00Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TOKEN = "token-de-teste-que-nao-pode-aparecer";
const SERVICE = "polaris-web-staging";
const ENV = { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: TOKEN };
const CHECK = [
  "--check",
  "--service",
  SERVICE,
  "--now",
  "2026-11-04T12:00:00Z",
];

const answer = (events, status = 200) => ({
  fetchImpl: () =>
    Promise.resolve({
      json: () => Promise.resolve({ result: { events: { events } } }),
      status,
    }),
});

const lineAt = (timestamp) => ({
  source: { event: "client_error", fingerprint: CANARY_FINGERPRINT },
  timestamp,
});

const check = (events, { status, env = ENV } = {}) =>
  run({ argv: CHECK, env, fetchImpl: answer(events, status).fetchImpl });

describe("the window of the canary", () => {
  it("counts a line at the very start and one at the very end of the window", async () => {
    const { code, output } = await check([lineAt(NOW - DAY), lineAt(NOW)]);
    expect(code).toBe(EXIT_OK);
    expect(output.found).toBe(2);
  });

  it("does not count a line one millisecond before the start or after the end", async () => {
    const { code, output } = await check([
      lineAt(NOW - DAY - 1),
      lineAt(NOW + 1),
    ]);
    expect(code).toBe(EXIT_BLIND);
    expect(output.found).toBe(0);
  });
});

describe("the answer of the API", () => {
  it.each([[500], [404], [300], [199]])(
    "HTTP %s is a failure of the source even with a line in the body",
    async (status) => {
      const { code, output } = await check([lineAt(NOW - MINUTE)], { status });
      expect(code).toBe(EXIT_API_FAILED);
      expect(output.reason).toBe(`source failed: HTTP ${status}`);
    }
  );

  it.each([[200], [299]])("takes HTTP %s as an answer", async (status) => {
    const { code } = await check([lineAt(NOW - MINUTE)], { status });
    expect(code).toBe(EXIT_OK);
  });

  it.each([
    ["a string", "worker"],
    ["null", null],
  ])(
    "a flat event whose own `source` field is %s is read as the event itself",
    async (_, source) => {
      const { code, output } = await check([
        {
          fingerprint: CANARY_FINGERPRINT,
          source,
          timestamp: NOW - MINUTE,
        },
      ]);
      expect(code).toBe(EXIT_OK);
      expect(output.found).toBe(1);
    }
  );
});

describe("the environment of the check", () => {
  it.each([
    ["the token", { CLOUDFLARE_ACCOUNT_ID: ACCOUNT }],
    ["the account", { CLOUDFLARE_API_TOKEN: TOKEN }],
  ])("without %s alone it does not call the API", async (_, env) => {
    let calls = 0;
    const { code, output } = await run({
      argv: CHECK,
      env,
      fetchImpl: () => {
        calls += 1;
        return answer([lineAt(NOW - MINUTE)]).fetchImpl();
      },
    });
    expect(code).toBe(EXIT_USAGE);
    expect(output.reason).toContain("are required");
    expect(calls).toBe(0);
  });
});
