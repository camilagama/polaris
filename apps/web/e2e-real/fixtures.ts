import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import {
  test as base,
  type BrowserContextOptions,
  type Page,
  expect as playwrightExpect,
  type TestInfo,
} from "@playwright/test";
import type { PolarisRpcClient } from "@polaris/contracts";
import { createAuthDatabase } from "@polaris/db/client";
import type { BetterAuthPlugin } from "better-auth";
import { testUtils } from "better-auth/plugins";
import { PREFERRED_ORGANIZATION_KEY } from "../src/lib/current-organization-model";
import { createBetterAuth } from "../src/server/auth";
import { journeyClientIp, journeyName, uuidV5 } from "./journey-names";
import { databaseUrl } from "./run-database";
import {
  ensureRunEnvironment,
  ownerDatabaseUrl,
  runDatabaseName,
} from "./run-environment";
import { commandSeed, startCommandIds } from "./seed";
import { beginAttemptInstant, testNow as attemptInstant } from "./test-instant";

/**
 * The fixture of the journeys (T-125a): one user, one organization and one browser context per test and attempt.
 * The session is made here, in Node, with Better Auth's `testUtils` and the run secret (the same the preview signs
 * with); the Worker never loads `testUtils` (e2e-real/confinement.test.ts). The data of a journey enters through
 * the Worker's own commands (`rpc`); only a state that `rpc` cannot produce (a billing row, a recurring expense's
 * `starts_on` moved to today, a sale dated beyond the server's 30-day window: `seedDatedSale`) enters by SQL, and
 * nothing else does. `sql` is the owner connection of the run database, for that and for the oracle (it ignores RLS,
 * so it never proves isolation).
 */

interface AuthHelpers {
  createUser: (overrides?: Record<string, unknown>) => { id: string };
  getAuthHeaders: (options: { userId: string }) => Promise<Headers>;
  getCookies: (options: { userId: string; domain?: string }) => Promise<
    {
      name: string;
      value: string;
      domain: string;
      path: string;
      httpOnly: boolean;
      secure: boolean;
      sameSite: "Lax" | "Strict" | "None";
      expires?: number;
    }[]
  >;
  saveUser: (user: { id: string }) => Promise<{ id: string }>;
}

export type Sql = ReturnType<typeof createAuthDatabase>["pool"];

export interface JourneyUser {
  headers: Headers;
  id: string;
  name: string;
  rpc: PolarisRpcClient;
}

export interface Journey {
  /** `qa-<project>-<journey>-t<attempt>`, with `-r<repetition>` after the first `--repeat-each` repetition */
  name: string;
  organizationId: string | undefined;
  page: Page;
  /** The owner connection of the run database (see the note at the top): for the state `rpc` cannot produce. */
  sql: Sql;
  user: JourneyUser;
}

/** The device of the browser context (viewport, touch, user agent), as a Playwright descriptor gives it. */
export type JourneyDevice = Pick<
  BrowserContextOptions,
  "deviceScaleFactor" | "hasTouch" | "isMobile" | "userAgent" | "viewport"
>;

export interface JourneyOptions {
  /** The device of the context; Playwright's default context (1280 × 720, no touch) when absent. */
  device?: JourneyDevice;
  /** Creates the organization through `organization.createInitial` (the onboarding journey does it on screen). */
  organization?: { timezone: string } | false;
}

const CLIENT_IP_HEADER = "cf-connecting-ip";

/** The instant a journey calls "now": the real clock when its attempt began (`test-instant.ts`). */
export function testNow(): number {
  return attemptInstant();
}

/** The instant the run began, captured once by the global setup: the same in a retry. Journeys read `testNow`. */
export function runT0(): number {
  const value = Number(process.env.E2E_T0);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("E2E_T0 is missing: the global setup sets it.");
  }
  return value;
}

export function rpcClient(origin: string, headers: Headers): PolarisRpcClient {
  const link = new RPCLink({
    fetch: (request: Request) => {
      const withSession = new Headers(request.headers);
      for (const [key, value] of headers) {
        withSession.set(key, value);
      }
      withSession.set("origin", origin);
      return fetch(new Request(request, { headers: withSession }));
    },
    method: "POST",
    url: new URL("/rpc", origin),
  });
  return createORPCClient(link);
}

/** The browser contexts a test opened, closed when it ends (fixture `contexts`). */
const openContexts: import("@playwright/test").BrowserContext[] = [];
/** The address each /rpc/ request of those contexts carried, against the journey's own. */
const rpcAddresses: Promise<RpcAddress>[] = [];

/** What reading one request's headers gave: the addresses, nothing (the target closed), or an error to fail on. */
type RpcAddress =
  | { clientIp: string; sent: string | undefined }
  | { failure: unknown }
  | null;

/** The one error that is expected when a request finishes while its context closes. */
const CLOSED_TARGET = /has been closed/;

let helpersPromise:
  | Promise<{ helpers: AuthHelpers; sql: Sql; close: () => Promise<void> }>
  | undefined;

function authHelpers() {
  helpersPromise ??= (async () => {
    const run = ensureRunEnvironment();
    const { db, pool } = createAuthDatabase(
      databaseUrl(ownerDatabaseUrl(), runDatabaseName(run.runId)),
      { maxConnections: 2 }
    );
    const auth = createBetterAuth({
      baseURL: "http://127.0.0.1",
      database: db,
      plugins: [testUtils() as unknown as BetterAuthPlugin],
      secret: run.secret,
    });
    const helpers = ((await auth.$context) as unknown as { test: AuthHelpers })
      .test;
    return { close: () => pool.end(), helpers, sql: pool };
  })();
  return helpersPromise;
}

export async function createJourneyUser(
  origin: string,
  name: string
): Promise<
  JourneyUser & { cookies: Awaited<ReturnType<AuthHelpers["getCookies"]>> }
> {
  const { helpers } = await authHelpers();
  const id = uuidV5(name);
  await helpers.saveUser(
    helpers.createUser({
      email: `${name}@e2e.invalid`,
      emailVerified: true,
      id,
      name,
    })
  );
  const headers = await helpers.getAuthHeaders({ userId: id });
  headers.set(CLIENT_IP_HEADER, journeyClientIp(name));
  const cookies = await helpers.getCookies({
    domain: new URL(origin).hostname,
    userId: id,
  });
  return { cookies, headers, id, name, rpc: rpcClient(origin, headers) };
}

/** A new session (cookies) of a user `createJourneyUser` made: the one before ended, as a sign-out ends it. */
export async function createJourneySession(
  origin: string,
  user: { id: string }
) {
  const { helpers } = await authHelpers();
  const cookies = await helpers.getCookies({
    domain: new URL(origin).hostname,
    userId: user.id,
  });
  return cookies.map((cookie) => ({
    ...cookie,
    expires: cookie.expires ?? -1,
  }));
}

export async function openJourney(
  browser: import("@playwright/test").Browser,
  testInfo: TestInfo,
  journey: string,
  options: JourneyOptions = {}
): Promise<Journey> {
  const origin = String(testInfo.project.use.baseURL);
  const name = journeyName(
    testInfo.project.name,
    journey,
    testInfo.retry,
    testInfo.repeatEachIndex
  );
  const user = await createJourneyUser(origin, name);
  const { sql } = await authHelpers();
  let organizationId: string | undefined;
  if (options.organization !== false) {
    const created = await user.rpc.organization.createInitial({
      name,
      timezone: options.organization?.timezone ?? "America/Sao_Paulo",
    });
    organizationId = created.organization.id;
  }
  const clientIp = journeyClientIp(name);
  const context = await browser.newContext({
    ...options.device,
    baseURL: origin,
    // the same address as the user's rpc calls: one rate limit bucket per test and attempt (journeyClientIp)
    extraHTTPHeaders: { [CLIENT_IP_HEADER]: clientIp },
    storageState: {
      cookies: user.cookies.map((cookie) => ({
        ...cookie,
        expires: cookie.expires ?? -1,
      })),
      origins: organizationId
        ? [
            {
              localStorage: [
                { name: PREFERRED_ORGANIZATION_KEY, value: organizationId },
              ],
              origin,
            },
          ]
        : [],
    },
  });
  openContexts.push(context);
  // checked when the test ends: every /rpc/ of the browser left with the journey's address, not 127.0.0.1 (only the
  // finished ones: `allHeaders` of a request a navigation aborted never settles). A background request (the
  // connection probe, the sync scheduler) can finish while the context closes: its headers can no longer be read,
  // so it is left out (null) instead of failing the journey with "Target page, context or browser has been closed".
  // Any other error reading the headers is kept and fails the journey below
  context.on("requestfinished", (request) => {
    if (new URL(request.url()).pathname.startsWith("/rpc/")) {
      rpcAddresses.push(
        request
          .allHeaders()
          .then((headers) => ({ clientIp, sent: headers[CLIENT_IP_HEADER] }))
          .catch((failure: unknown) =>
            failure instanceof Error && CLOSED_TARGET.test(failure.message)
              ? null
              : { failure }
          )
      );
    }
  });
  const page = await context.newPage();
  // fixed at the instant of the attempt and RUNNING: timers (outbox, the 4 s get-session, the lease `exp`, debounce)
  // advance as usual
  await page.clock.install({ time: testNow() });
  console.log(`journey ${name} (now ${new Date(testNow()).toISOString()})`);
  return { name, organizationId, page, sql, user };
}

export const test = base.extend<{ contexts: undefined }, { sql: Sql }>({
  contexts: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright fixtures need the object pattern as first argument
    async ({}, use, testInfo) => {
      beginAttemptInstant();
      // the command ids of this attempt come from the seed: printed on failure, `E2E_SEED` reproduces them
      startCommandIds(
        `${testInfo.project.name}/${testInfo.titlePath.join("/")}/t${testInfo.retry}`
      );
      await use(undefined);
      if (testInfo.status !== testInfo.expectedStatus) {
        console.error(
          `E2E_SEED=${commandSeed()} reproduces the command ids of this attempt.`
        );
        testInfo.annotations.push({
          description: commandSeed(),
          type: "E2E_SEED",
        });
      }
      const addresses = await Promise.all(rpcAddresses.splice(0));
      const contexts = openContexts.splice(0);
      await Promise.all(contexts.map((context) => context.close()));
      if (testInfo.status === testInfo.expectedStatus) {
        const failures = addresses.filter(
          (address) => address !== null && "failure" in address
        );
        playwrightExpect(
          failures,
          "the headers of every /rpc/ of the browser could be read"
        ).toEqual([]);
        const read = addresses.filter(
          (address) => address !== null && "sent" in address
        );
        // a journey that read none would pass the address check without checking anything; a test that opened no
        // browser context (the `pilha` project, over `request` and `rpcClient`) has no address to read
        if (contexts.length > 0) {
          playwrightExpect(
            read.length,
            "at least one /rpc/ address of the browser was read"
          ).toBeGreaterThan(0);
        }
        playwrightExpect(
          read.filter((address) => address.sent !== address.clientIp),
          "every /rpc/ of the browser carries the journey's client address"
        ).toEqual([]);
      }
    },
    { auto: true },
  ],
  sql: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright fixtures need the object pattern as first argument
    async ({}, use) => {
      const { close, sql } = await authHelpers();
      await use(sql);
      helpersPromise = undefined;
      await close();
    },
    { auto: true, scope: "worker" },
  ],
});

export const expect = playwrightExpect;

/** The oRPC code of a refused call ("FORBIDDEN", "NOT_FOUND", ...); fails if the call answers. */
export async function refusedWith(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return String((error as { code?: unknown }).code ?? "no code");
  }
  throw new Error("The call was expected to be refused, and it answered.");
}
