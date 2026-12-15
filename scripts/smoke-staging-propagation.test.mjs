import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { polarisContract } from "../packages/contracts/src/index.ts";
import {
  attempt,
  RELEASE_WAIT_CEILING_MS,
  runSmoke,
  STAGING_ACCESS_TEAM,
  smokeChecks,
} from "./smoke-staging.mjs";

const origins = {
  admin: "https://admin.araute.app",
  catalog: "https://catalogo.araute.app",
  web: "https://dash.araute.app",
};

const COMMIT = "9b3d37ed5c223fba78109e32e9196bb294b35358";
const RELEASE = "9b3d37ed5c22";
const OLD_RELEASE = "0123456789ab";
const INDEX = "<!doctype html><title>Polaris</title>";
const OLD_INDEX = "<!doctype html><title>Antes</title>";
const SERVICE_WORKER = "self.addEventListener('install', () => {});";
const OLD_SERVICE_WORKER = "self.addEventListener('fetch', () => {});";
const SHELL_CSP =
  "default-src 'self'; script-src 'self'; connect-src 'self' data: https://o4510000000000000.ingest.us.sentry.io";
const REQUEST_ID = "0199c2d0-0000-7000-8000-0000000000aa";
const AUTH_METHODS = {
  emailPassword: true,
  google: true,
  turnstileSiteKey: "0x4AAAAAAFhym3AGtjg2fgH0",
};
const SHELL_CHECK = "web / (SPA shell with CSP, equal to the artifact)";
const SW_CHECK = "web /sw.js (equal to the artifact)";
const ENTRAR_CHECK = "web /entrar (the shell, equal to the artifact)";
const ROBOTS_CHECK = "catalog /robots.txt (release of the Worker)";
const HEALTH_CHECK = "web /health (release of the Worker)";
const CEILING_SECONDS = RELEASE_WAIT_CEILING_MS / 1000;

const noPause = () => Promise.resolve();

/** What Access answers to a request without its cookie: a redirect to the login of the team. */
const toAccessLogin = (path) =>
  answer(302, {
    location: `https://${STAGING_ACCESS_TEAM}/cdn-cgi/access/login/admin.araute.app?kid=x&redirect_url=${encodeURIComponent(path)}`,
  });

/** A clock that moves only when something sleeps, so no test waits for real. */
function fakeClock() {
  let elapsed = 0;
  const sleeps = [];
  return {
    advance: (ms) => {
      elapsed += ms;
    },
    now: () => elapsed,
    sleep: (ms) => {
      sleeps.push(ms);
      elapsed += ms;
      return Promise.resolve();
    },
    sleeps,
  };
}

let buildDir = "";

beforeAll(async () => {
  buildDir = await mkdtemp(join(tmpdir(), "smoke-staging-propagation-"));
  await writeFile(join(buildDir, "index.html"), INDEX);
  await writeFile(join(buildDir, "sw.js"), SERVICE_WORKER);
});

afterAll(async () => {
  await rm(buildDir, { force: true, recursive: true });
});

const answer = (status, headers = {}, body = null) =>
  new Response(body, { headers, status });

const fromWorker = (status, headers = {}, body = null) =>
  answer(status, { "x-request-id": REQUEST_ID, ...headers }, body);

const json = (value) => JSON.stringify(value);

/** What the origin check of the Worker answers (`middleware/origin-check.ts`). */
const forbidden = (code = "forbidden") =>
  fromWorker(
    403,
    { "content-type": "application/json" },
    json({ error: { code }, requestId: REQUEST_ID })
  );

/** The input schema of a procedure of the contract decides between 400 (invalid body) and 401 (no session). */
function anonymousCall(procedure, init) {
  const schema = procedure["~orpc"].inputSchema;
  const input = JSON.parse(init.body).json;
  if (schema && !schema.safeParse(input).success) {
    return fromWorker(400);
  }
  return fromWorker(
    401,
    { "content-type": "application/json" },
    json({ json: { code: "UNAUTHORIZED" } })
  );
}

/** What the billing webhook route answers (`routes/billing-webhooks.ts`) to a delivery without proof, or without the provider's secrets. */
const webhookRefusal = (status = 401, code = "unauthorized") =>
  fromWorker(
    status,
    { "content-type": "application/json" },
    json({ error: { code }, requestId: REQUEST_ID })
  );

/** A staging that answers every check as expected. */
function stagingAnswer(url, init = {}) {
  const origin = new Headers(init.headers).get("origin");
  switch (url) {
    case `${origins.web}/health`:
      return fromWorker(
        200,
        { "x-polaris-release": RELEASE },
        json({ status: "ok" })
      );
    case `${origins.web}/`:
      return answer(200, { "content-security-policy": SHELL_CSP }, INDEX);
    case `${origins.web}/sw.js`:
      return answer(200, {}, SERVICE_WORKER);
    case `${origins.web}/entrar`:
      return answer(200, {}, INDEX);
    case `${origins.web}/api/auth-methods`:
      return fromWorker(200, {}, json(AUTH_METHODS));
    case `${origins.web}/api/auth/get-session`:
      return fromWorker(200, {}, "null");
    case `${origins.web}/rpc/system/ping`:
      return origin === origins.web
        ? fromWorker(200, {}, json({ json: { message: "pong" } }))
        : forbidden();
    case `${origins.web}/rpc/organization/listMine`:
      return anonymousCall(polarisContract.organization.listMine, init);
    case `${origins.web}/rpc/organization/createInitial`:
      return anonymousCall(polarisContract.organization.createInitial, init);
    case `${origins.web}/webhooks/billing/asaas`:
    case `${origins.web}/webhooks/billing/woovi`:
    case `${origins.web}/webhooks/email/resend`:
      return webhookRefusal();
    case `${origins.catalog}/`:
      return answer(200, {
        "content-security-policy": "script-src 'nonce-abc' 'strict-dynamic'",
      });
    case `${origins.catalog}/robots.txt`:
      return answer(200, { "x-polaris-release": RELEASE }, "User-agent: *\n");
    case `${origins.admin}/health`:
      return toAccessLogin("/health");
    case `${origins.admin}/api/whoami`:
      return toAccessLogin("/api/whoami");
    default:
      return answer(404);
  }
}

/** `override` replaces the answer of one URL; a function there gets the request too. */
const fakeStaging =
  (override = {}) =>
  (url, init) => {
    if (url in override) {
      const replaced = override[url];
      return Promise.resolve(
        typeof replaced === "function" ? replaced(init) : replaced
      );
    }
    return Promise.resolve(stagingAnswer(url, init));
  };

/**
 * `/` and the sign-in page, the service worker and the release of the Worker as the edge serves them: the old ones
 * while `isOld()` says so, and the new ones afterwards.
 */
const PAGES = {
  entrar: {
    answer: (old) => answer(200, {}, old ? OLD_INDEX : INDEX),
    check: ENTRAR_CHECK,
    url: `${origins.web}/entrar`,
  },
  health: {
    answer: (old) =>
      fromWorker(
        200,
        { "x-polaris-release": old ? OLD_RELEASE : RELEASE },
        "{}"
      ),
    check: HEALTH_CHECK,
    url: `${origins.web}/health`,
  },
  robots: {
    answer: (old) =>
      answer(
        200,
        { "x-polaris-release": old ? OLD_RELEASE : RELEASE },
        "User-agent: *\n"
      ),
    check: ROBOTS_CHECK,
    url: `${origins.catalog}/robots.txt`,
  },
  shell: {
    answer: (old) =>
      answer(
        200,
        { "content-security-policy": SHELL_CSP },
        old ? OLD_INDEX : INDEX
      ),
    check: SHELL_CHECK,
    url: `${origins.web}/`,
  },
  sw: {
    answer: (old) => answer(200, {}, old ? OLD_SERVICE_WORKER : SERVICE_WORKER),
    check: SW_CHECK,
    url: `${origins.web}/sw.js`,
  },
};

/**
 * A staging where the pages in `late` answer with the old version until the fake clock reaches `arrivesAt`. The
 * first read of a page is the one of the release wait (or of the first try), so a page that is `late` after
 * `fromCall` reads is correct before it.
 */
function lateStaging(
  clock,
  late,
  { arrivesAt = Number.POSITIVE_INFINITY, fromCall = 1 } = {}
) {
  const calls = {};
  const override = {};
  for (const key of late) {
    const page = PAGES[key];
    calls[key] = 0;
    override[page.url] = () => {
      calls[key] += 1;
      return page.answer(calls[key] >= fromCall && clock.now() < arrivesAt);
    };
  }
  return { calls, fetchImpl: vi.fn(fakeStaging(override)) };
}

const run = (clock, fetchImpl, pause = noPause) =>
  runSmoke(origins, { buildDir, clock, commit: COMMIT }, fetchImpl, pause);

describe("the smoke waits for the edge to serve the files of the deploy", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.each([
    ["/sw.js", "sw", 1],
    ["/", "shell", 1],
    ["/entrar", "entrar", 1],
    ["/robots.txt", "robots", 2],
    ["/health", "health", 2],
  ])(
    "%s with the previous version for more than 3 tries",
    (_name, key, fromCall) => {
      it("passes when it is right again before the ceiling", async () => {
        const clock = fakeClock();
        const { calls, fetchImpl } = lateStaging(clock, [key], {
          arrivesAt: 60_000,
          fromCall,
        });
        expect(await run(clock, fetchImpl)).toEqual([]);
        expect(calls[key]).toBeGreaterThan(3 + (fromCall - 1));
        expect(clock.now()).toBeGreaterThanOrEqual(60_000);
        expect(clock.now()).toBeLessThan(RELEASE_WAIT_CEILING_MS);
      });

      it("fails with the same message, and the fake clock does not pass the ceiling, when it never gets right", async () => {
        const clock = fakeClock();
        const { fetchImpl } = lateStaging(clock, [key], { fromCall });
        const failures = await run(clock, fetchImpl);
        const reason = {
          entrar: "200 shell different",
          health: "200 release different",
          robots: "200 release different",
          shell: "200 shell different",
          sw: "200 service worker different",
        }[key];
        expect(failures.at(-1)).toBe(`${PAGES[key].check}: ${reason}`);
        expect(clock.now()).toBeLessThanOrEqual(RELEASE_WAIT_CEILING_MS);
      });
    }
  );

  it("uses the pause of the attempts for the first 3 tries and the clock, doubling up to 15 s, for the extra ones", async () => {
    const clock = fakeClock();
    const { calls, fetchImpl } = lateStaging(clock, ["sw"]);
    const pause = vi.fn(noPause);
    expect(await run(clock, fetchImpl, pause)).toEqual([
      `${SW_CHECK}: 200 service worker different`,
    ]);
    expect(pause).toHaveBeenCalledTimes(2);
    expect(clock.sleeps).toEqual([
      2000, 4000, 8000, 15_000, 15_000, 15_000, 15_000, 15_000, 15_000, 15_000,
      1000,
    ]);
    expect(calls.sw).toBe(3 + clock.sleeps.length);
    expect(clock.now()).toBe(RELEASE_WAIT_CEILING_MS);
  });

  it("never lets a pause pass what is left of the ceiling", async () => {
    const clock = fakeClock();
    clock.advance(1_000_000);
    const { fetchImpl } = lateStaging(clock, ["sw"]);
    await run(clock, fetchImpl);
    const total = clock.sleeps.reduce((sum, ms) => sum + ms, 0);
    expect(total).toBe(RELEASE_WAIT_CEILING_MS);
    expect(Math.max(...clock.sleeps)).toBeLessThanOrEqual(15_000);
  });

  it("gives two late checks the same ceiling, not 120 s each", async () => {
    const clock = fakeClock();
    const { calls, fetchImpl } = lateStaging(clock, ["sw", "entrar"]);
    expect(await run(clock, fetchImpl)).toEqual([
      `${SW_CHECK}: 200 service worker different`,
      `${ENTRAR_CHECK}: 200 shell different`,
    ]);
    expect(clock.now()).toBe(RELEASE_WAIT_CEILING_MS);
    expect(calls.entrar).toBe(3);
  });

  it("counts the ceiling from the start of the release wait, so a wait that took 30 s leaves 90 s", async () => {
    const clock = fakeClock();
    const { fetchImpl } = lateStaging(clock, ["health", "sw"], {
      arrivesAt: 30_000,
    });
    const stale = fetchImpl.getMockImplementation();
    fetchImpl.mockImplementation((url, init) =>
      url === PAGES.sw.url && clock.now() >= 30_000
        ? Promise.resolve(PAGES.sw.answer(true))
        : stale(url, init)
    );
    const failures = await run(clock, fetchImpl);
    expect(failures).toEqual([`${SW_CHECK}: 200 service worker different`]);
    expect(clock.now()).toBe(RELEASE_WAIT_CEILING_MS);
  });

  it("keeps the 120 s message of the release wait and the 3 tries once the wait ate the ceiling", async () => {
    const clock = fakeClock();
    const { calls, fetchImpl } = lateStaging(clock, ["health", "sw"]);
    expect(await run(clock, fetchImpl)).toEqual([
      `release wait (web): the release ${RELEASE} did not reach the edge in ${CEILING_SECONDS} s; active: ${OLD_RELEASE}`,
      `${HEALTH_CHECK}: 200 release different`,
      `${SW_CHECK}: 200 service worker different`,
    ]);
    expect(calls.sw).toBe(3);
    expect(clock.now()).toBe(RELEASE_WAIT_CEILING_MS);
  });

  describe("a reason that is not the previous version keeps exactly 3 tries", () => {
    it.each([
      ["not 200", () => answer(500, {}, "x"), `${SW_CHECK}: 500 not 200`, "sw"],
      [
        "no CSP",
        () => answer(200, {}, INDEX),
        `${SHELL_CHECK}: 200 no CSP`,
        "shell",
      ],
      [
        "release absent",
        () => answer(200, {}, "User-agent: *\n"),
        `${ROBOTS_CHECK}: 200 release absent`,
        "robots",
      ],
    ])("%s", async (_name, replaced, expected, key) => {
      const clock = fakeClock();
      const calls = { n: 0 };
      const fetchImpl = vi.fn(
        fakeStaging({
          [PAGES[key].url]: () => {
            calls.n += 1;
            return key === "robots" && calls.n === 1
              ? PAGES.robots.answer(false)
              : replaced();
          },
        })
      );
      const failures = await run(clock, fetchImpl);
      expect(failures).toEqual([expected]);
      expect(calls.n).toBe(key === "robots" ? 4 : 3);
      expect(clock.sleeps).toEqual([]);
    });

    it("a release header that is not a release of 12 hex characters", async () => {
      const clock = fakeClock();
      let calls = 0;
      const fetchImpl = vi.fn(
        fakeStaging({
          [PAGES.robots.url]: () => {
            calls += 1;
            return answer(
              200,
              { "x-polaris-release": calls === 1 ? RELEASE : "not-a-release" },
              "User-agent: *\n"
            );
          },
        })
      );
      expect(await run(clock, fetchImpl)).toEqual([
        `${ROBOTS_CHECK}: 200 release different`,
      ]);
      expect(calls).toBe(4);
      expect(clock.sleeps).toEqual([]);
    });

    it("a network error", async () => {
      const clock = fakeClock();
      let calls = 0;
      const fetchImpl = vi.fn(
        fakeStaging({
          [PAGES.sw.url]: () => {
            calls += 1;
            throw Object.assign(new TypeError("fetch failed"), {
              cause: { code: "ETIMEDOUT" },
            });
          },
        })
      );
      expect(await run(clock, fetchImpl)).toEqual([
        `${SW_CHECK}: TypeError ETIMEDOUT`,
      ]);
      expect(calls).toBe(3);
      expect(clock.sleeps).toEqual([]);
    });

    it("the platform check does not repeat", async () => {
      const check = smokeChecks(origins, {
        release: RELEASE,
        shell: { index: "", serviceWorker: "" },
      }).find(({ platform }) => platform);
      const clock = fakeClock();
      const fetchImpl = vi.fn(() => Promise.resolve(answer(503)));
      const result = await attempt(check, fetchImpl, noPause, undefined, {
        clock,
        deadline: RELEASE_WAIT_CEILING_MS,
      });
      expect(result).toEqual({ outcome: "cpu/plataforma 503", passed: false });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(clock.sleeps).toEqual([]);
    });
  });

  describe("an extra try that brings another reason stops there and fails with it", () => {
    it.each([
      [
        "a status other than 200",
        "sw",
        1,
        () => answer(502),
        `${SW_CHECK}: 502 not 200`,
      ],
      [
        "a network error",
        "sw",
        1,
        () => {
          throw Object.assign(new TypeError("fetch failed"), {
            cause: { code: "ECONNRESET" },
          });
        },
        `${SW_CHECK}: TypeError ECONNRESET`,
      ],
      [
        "a shell without CSP",
        "shell",
        1,
        () => answer(200, {}, INDEX),
        `${SHELL_CHECK}: 200 no CSP`,
      ],
      [
        "a shell whose CSP does not open the Sentry ingest",
        "shell",
        1,
        () =>
          answer(
            200,
            { "content-security-policy": "default-src 'self'" },
            INDEX
          ),
        `${SHELL_CHECK}: 200 sentry ingest host missing in CSP`,
      ],
      [
        "a release that is absent",
        "robots",
        2,
        () => answer(200, {}, "User-agent: *\n"),
        `${ROBOTS_CHECK}: 200 release absent`,
      ],
    ])("%s", async (_name, key, fromCall, extra, expected) => {
      const clock = fakeClock();
      let calls = 0;
      const fetchImpl = vi.fn(
        fakeStaging({
          [PAGES[key].url]: () => {
            calls += 1;
            return calls <= 3 + fromCall
              ? PAGES[key].answer(calls >= fromCall)
              : extra();
          },
        })
      );
      expect(await run(clock, fetchImpl)).toEqual([expected]);
      expect(calls).toBe(4 + fromCall);
      expect(clock.sleeps).toEqual([2000, 4000]);
    });
  });

  it("without the ceiling (a caller that gives none), a check keeps the 3 tries", async () => {
    const check = smokeChecks(origins, {
      release: RELEASE,
      shell: { index: "", serviceWorker: "" },
    }).find(({ url }) => url === PAGES.sw.url);
    const fetchImpl = vi.fn(() => Promise.resolve(PAGES.sw.answer(true)));
    const result = await attempt(check, fetchImpl, noPause);
    expect(result.passed).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
});
