import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createBillingStore } from "../src/billing-store";
import { createDatabase } from "../src/client";
import {
  createTenantFixture,
  disposableHostPattern,
  expectSqlState,
  gateBranchPattern,
  journalMigrationCount,
  poolerPattern,
  redactedFailure,
  requiredEnvironment,
  runtimeRole,
  temporaryRuntimeUrl,
} from "./sales-gate-support";

/**
 * The payer's reservation (ADR 0101) on a real PostgreSQL 18:
 * `withPayerLock` of the production store needs one connection of the billing role
 * at a time, two checkouts of one payer never overlap and make one subscription, a
 * live reservation is waited for and then refused with 55P03, an expired one is
 * taken at once and its old holder cannot release the new one, an operation that
 * throws releases, a release that fails changes nothing of the answer, only the
 * billing role reaches the table, and another payer does not wait. Every section
 * runs and every failure is reported: each one uses its own keys.
 */
const expectedDatabase =
  process.env.POLARIS_GATE_DATABASE ??
  process.env.POLARIS_SALES_GATE_DATABASE ??
  "neondb";

const TABLE = "billing_payer_reservations";
const TAKE = `INSERT INTO public.${TABLE}`;

/** Provider references of this run: the gate can run again on the same database. */
const run = randomUUID().slice(0, 8);
/** A payer key of the shape the app derives (8 hex digits), new at each use. */
const newKey = () => randomBytes(4).toString("hex");

type Admin = ReturnType<typeof createDatabase>["pool"];
type Store = ReturnType<typeof createBillingStore>;

interface Context {
  admin: Admin;
  billingUrl: string;
  /** A login of the billing role that the server lets open one connection only. */
  oneConnectionUrl: string;
  runtimeUrl: string;
  stores: [Store, Store];
  /** The warnings the store logged since the section began. */
  warnings: { event: string; fields: string }[];
}

interface Reservation {
  lives_for: string;
  token: string;
}

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** `promise`, or a failure naming what never happened: a gate never hangs on a wait that will not end. */
async function within<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function reservationOf(
  admin: Admin,
  key: string
): Promise<Reservation | null> {
  const found = await admin.query<Reservation>(
    `SELECT token, extract(epoch FROM expires_at - now())::text AS lives_for FROM public.${TABLE} WHERE payer_lock_key = $1`,
    [key]
  );
  return found.rows[0] ?? null;
}

/** A reservation written by someone else, ending `seconds` from now by the database's clock. */
async function plant(
  admin: Admin,
  key: string,
  seconds: number
): Promise<string> {
  const token = randomUUID();
  await admin.query(
    `INSERT INTO public.${TABLE} (payer_lock_key, token, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [key, token, seconds]
  );
  return token;
}

async function databaseNow(admin: Admin): Promise<Date> {
  const found = await admin.query<{ now: Date }>("SELECT now() AS now");
  const [row] = found.rows;
  assert.ok(row);
  return row.now;
}

async function newStoreOrganization(admin: Admin, label: string) {
  const tenant = await createTenantFixture(
    admin,
    `payer reservation ${label}`,
    "America/Sao_Paulo",
    "free"
  );
  return tenant.organizationId;
}

/** Runs `work` with every take of a reservation passing through `answered`; the stores' own pools are `pg`'s. */
async function watchingTakes<T>(
  answered: (result: { rows: unknown[] }) => { rows: unknown[] },
  work: () => Promise<T>
): Promise<T> {
  const original = Pool.prototype.query;
  Pool.prototype.query = function (this: Pool, ...args: unknown[]) {
    const answer = Reflect.apply(original, this, args) as Promise<{
      rows: unknown[];
    }>;
    const [text] = args;
    return typeof text === "string" && text.includes(TAKE)
      ? answer.then(answered)
      : answer;
  } as typeof original;
  try {
    return await work();
  } finally {
    Pool.prototype.query = original;
  }
}

async function oneConnectionOnly({ admin, oneConnectionUrl }: Context) {
  const organizationId = await newStoreOrganization(admin, "one connection");
  const providerRef = `res_one_${run}`;
  const occurredAt = await databaseNow(admin);
  const store = createBillingStore(oneConnectionUrl);
  try {
    await store.withPayerLock(newKey(), async () => {
      // what `commands.ts` does under the lock, in its order
      assert.equal(await store.readProviderLink(organizationId), null);
      await store.attachProvider(organizationId, "woovi", providerRef);
      const stored = await store.recordEvent({
        fact: { occurredAt, type: "subscription_cancelled" },
        provider: "woovi",
        providerEventId: `payer-reservation-gate-${randomUUID()}`,
        providerRef,
      });
      const processed = await store.processEvent(stored.id);
      assert.notEqual(processed.status, "failed");
      assert.ok(await store.readRecord(organizationId));
    });
    assert.equal(
      (await store.readProviderLink(organizationId))?.providerRef,
      providerRef
    );
  } finally {
    await store.close();
  }
}

async function twoCheckoutsOfOnePayer({ admin, stores }: Context) {
  const organizationId = await newStoreOrganization(admin, "two checkouts");
  const key = newKey();
  const created: string[] = [];
  let running = 0;
  let peak = 0;
  const start = deferred();
  const checkout = async (store: Store) => {
    await start.promise;
    return await store.withPayerLock(key, async () => {
      running += 1;
      peak = Math.max(peak, running);
      try {
        const link = await store.readProviderLink(organizationId);
        if (link) {
          return link.providerRef;
        }
        // the provider creating the subscription: longer than two tries of the one that waits
        await sleep(700);
        const providerRef = `res_two_${run}_${created.length}_${randomUUID()}`;
        created.push(providerRef);
        await store.attachProvider(organizationId, "woovi", providerRef);
        return providerRef;
      } finally {
        running -= 1;
      }
    });
  };
  let refused = 0;
  const answers = await watchingTakes(
    (result) => {
      refused += result.rows.length === 0 ? 1 : 0;
      return result;
    },
    () => {
      const both = Promise.all(stores.map(checkout));
      start.resolve();
      return within(both, 20_000, "the two checkouts never ended");
    }
  );
  assert.equal(peak, 1, "the operations of one payer overlapped");
  assert.equal(created.length, 1, "a second subscription was created");
  assert.ok(refused > 0, "the two checkouts never met: nothing was proven");
  assert.deepEqual(answers, [created[0], created[0]]);
  assert.equal(await reservationOf(admin, key), null);
}

async function waitRunsOut({ admin, stores: [store] }: Context) {
  const key = newKey();
  const token = await plant(admin, key, 3600);
  let ran = false;
  const started = performance.now();
  await assert.rejects(
    () =>
      store.withPayerLock(key, () => {
        ran = true;
        return Promise.resolve();
      }),
    { code: "55P03" }
  );
  const waited = performance.now() - started;
  assert.equal(ran, false, "the operation ran without the reservation");
  assert.ok(waited >= 9500 && waited < 20_000, `waited ${waited} ms`);
  assert.equal(
    (await reservationOf(admin, key))?.token,
    token,
    "the other's reservation was touched"
  );
  await admin.query(`DELETE FROM public.${TABLE} WHERE payer_lock_key = $1`, [
    key,
  ]);
}

async function expiredIsTaken({ admin, stores, warnings }: Context) {
  const [first, second] = stores;
  const key = newKey();
  const firstIn = deferred();
  const firstOut = deferred();
  const secondIn = deferred();
  const secondOut = deferred();
  const old = first.withPayerLock(key, async () => {
    firstIn.resolve();
    await firstOut.promise;
    return "old";
  });
  let taking: Promise<string> | undefined;
  try {
    await within(firstIn.promise, 5000, "the first holder never got in");
    const taken = await reservationOf(admin, key);
    assert.ok(taken);
    const lives = Number(taken.lives_for);
    assert.ok(lives > 100 && lives <= 120, `lives for ${lives} s`);
    // the first holder's time ran out while its operation still runs
    await admin.query(
      `UPDATE public.${TABLE} SET expires_at = now() - interval '1 second' WHERE payer_lock_key = $1`,
      [key]
    );
    taking = second.withPayerLock(key, async () => {
      secondIn.resolve();
      await secondOut.promise;
      return "new";
    });
    await within(secondIn.promise, 5000, "an expired reservation was waited");
    const renewed = await reservationOf(admin, key);
    assert.ok(renewed && renewed.token !== taken.token);
    assert.ok(Number(renewed.lives_for) > 100);
    firstOut.resolve();
    assert.equal(await old, "old");
    assert.equal(
      (await reservationOf(admin, key))?.token,
      renewed.token,
      "the old token released the new holder's reservation"
    );
    assert.deepEqual(
      warnings.map((warning) => warning.event),
      ["billing_payer_reservation_lost"]
    );
    assert.ok(!warnings.some((warning) => warning.fields.includes(key)));
  } finally {
    firstOut.resolve();
    secondOut.resolve();
    await Promise.allSettled([old, taking]);
  }
  assert.equal(await taking, "new");
  assert.equal(await reservationOf(admin, key), null);
}

async function thrownReleases({ admin, stores: [store] }: Context) {
  const key = newKey();
  const failure = new Error("payer reservation gate operation");
  await assert.rejects(
    () => store.withPayerLock(key, () => Promise.reject(failure)),
    (error: unknown) => error === failure
  );
  assert.equal(await reservationOf(admin, key), null);
  assert.equal(
    await store.withPayerLock(key, () => Promise.resolve("again")),
    "again"
  );
}

/** A take that wrote its row and whose answer never arrived: the release still removes it. */
async function lostTakeReleases({ admin, stores: [store] }: Context) {
  const key = newKey();
  const lost = new Error("payer reservation gate lost answer");
  let taken = 0;
  let ran = false;
  await watchingTakes(
    (result) => {
      taken += result.rows.length;
      throw lost;
    },
    () =>
      assert.rejects(
        () =>
          store.withPayerLock(key, () => {
            ran = true;
            return Promise.resolve();
          }),
        (error: unknown) => error === lost
      )
  );
  assert.equal(taken, 1, "the take never wrote its row");
  assert.equal(ran, false);
  assert.equal(await reservationOf(admin, key), null);
}

async function failedReleaseChangesNothing({
  admin,
  stores: [store],
  warnings,
}: Context) {
  const answered = newKey();
  const thrown = newKey();
  const failure = new Error("payer reservation gate operation");
  await admin.query(
    `REVOKE DELETE ON public.${TABLE} FROM polaris_billing_runtime`
  );
  try {
    assert.equal(
      await store.withPayerLock(answered, () => Promise.resolve("kept")),
      "kept"
    );
    await assert.rejects(
      () => store.withPayerLock(thrown, () => Promise.reject(failure)),
      (error: unknown) => error === failure
    );
  } finally {
    await admin.query(
      `GRANT DELETE ON public.${TABLE} TO polaris_billing_runtime`
    );
  }
  const failed = warnings.filter(
    (warning) => warning.event === "billing_payer_reservation_release_failed"
  );
  assert.equal(failed.length, 2);
  assert.ok(failed.every((warning) => warning.fields.includes("42501")));
  assert.ok(
    !warnings.some(
      (warning) =>
        warning.fields.includes(answered) || warning.fields.includes(thrown)
    )
  );
  // the validity is what ends them
  await admin.query(
    `DELETE FROM public.${TABLE} WHERE payer_lock_key IN ($1, $2)`,
    [answered, thrown]
  );
}

async function oldLeftoversGo({ admin, stores: [store] }: Context) {
  const old = newKey();
  const recent = newKey();
  await plant(admin, old, -2 * 86_400);
  await plant(admin, recent, -3600);
  await store.withPayerLock(newKey(), () => Promise.resolve());
  assert.equal(
    await reservationOf(admin, old),
    null,
    "a reservation ended for more than a day stayed"
  );
  assert.ok(await reservationOf(admin, recent));
  await admin.query(`DELETE FROM public.${TABLE} WHERE payer_lock_key = $1`, [
    recent,
  ]);
}

async function onlyBillingReaches({ admin, billingUrl, runtimeUrl }: Context) {
  const key = newKey();
  await plant(admin, key, 3600);
  const app = createDatabase(runtimeUrl, { maxConnections: 1 });
  const billing = createDatabase(billingUrl, { maxConnections: 1 });
  const insert = `INSERT INTO public.${TABLE} (payer_lock_key, token, expires_at) VALUES ($1, gen_random_uuid(), now())`;
  try {
    for (const [label, text, values] of [
      ["select", `SELECT token FROM public.${TABLE}`, []],
      ["insert", insert, [newKey()]],
      ["update", `UPDATE public.${TABLE} SET expires_at = now()`, []],
      ["delete", `DELETE FROM public.${TABLE}`, []],
    ] as const) {
      // biome-ignore lint/performance/noAwaitInLoops: One connection, one refusal at a time.
      await expectSqlState(
        () => app.pool.query(text, [...values]),
        "42501",
        `the app's role: ${label}`
      );
    }
    await expectSqlState(
      () =>
        billing.pool.query(`UPDATE public.${TABLE} SET payer_lock_key = $1`, [
          newKey(),
        ]),
      "42501",
      "the billing role never renames a key"
    );
    await expectSqlState(
      () => billing.pool.query(`TRUNCATE public.${TABLE}`),
      "42501",
      "the billing role never truncates"
    );
    await expectSqlState(
      () => billing.pool.query(insert, ["12345678901"]),
      "23514",
      "a key is 8 hex digits, never a document",
      `${TABLE}_key_shape`
    );
  } finally {
    await app.pool.end();
    await billing.pool.end();
  }
  const security = await admin.query<{ enabled: boolean; forced: boolean }>(
    `SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_catalog.pg_class WHERE oid = 'public.${TABLE}'::regclass`
  );
  assert.deepEqual(security.rows, [{ enabled: true, forced: true }]);
  const policies = await admin.query<{ cmd: string; roles: string }>(
    "SELECT cmd, roles::text AS roles FROM pg_catalog.pg_policies WHERE schemaname = 'public' AND tablename = $1 ORDER BY cmd",
    [TABLE]
  );
  assert.deepEqual(
    policies.rows,
    ["DELETE", "INSERT", "SELECT", "UPDATE"].map((cmd) => ({
      cmd,
      roles: "{polaris_billing_runtime}",
    }))
  );
  const tableGrants = await admin.query<{ entry: string }>(
    "SELECT grantee || ':' || privilege_type AS entry FROM information_schema.table_privileges WHERE table_schema = 'public' AND table_name = $1 AND grantee <> CURRENT_USER ORDER BY 1",
    [TABLE]
  );
  assert.deepEqual(
    tableGrants.rows.map((row) => row.entry),
    ["DELETE", "INSERT", "SELECT"].map(
      (privilege) => `polaris_billing_runtime:${privilege}`
    )
  );
  const updated = await admin.query<{ entry: string }>(
    "SELECT grantee || ':' || column_name AS entry FROM information_schema.column_privileges WHERE table_schema = 'public' AND table_name = $1 AND privilege_type = 'UPDATE' AND grantee <> CURRENT_USER ORDER BY 1",
    [TABLE]
  );
  assert.deepEqual(
    updated.rows.map((row) => row.entry),
    ["polaris_billing_runtime:expires_at", "polaris_billing_runtime:token"]
  );
  await admin.query(`DELETE FROM public.${TABLE} WHERE payer_lock_key = $1`, [
    key,
  ]);
}

async function anotherPayerGoesOn({ stores: [first, second] }: Context) {
  const entered = deferred();
  const release = deferred();
  const holding = first.withPayerLock(newKey(), async () => {
    entered.resolve();
    await release.promise;
  });
  try {
    await within(entered.promise, 5000, "the first payer never got in");
    assert.equal(
      await within(
        second.withPayerLock(newKey(), () => Promise.resolve("other")),
        5000,
        "another payer waited"
      ),
      "other"
    );
  } finally {
    release.resolve();
    await holding;
  }
}

const SECTIONS: [string, (context: Context) => Promise<void>][] = [
  [
    "one connection of the billing role is enough for what runs under the reservation",
    oneConnectionOnly,
  ],
  [
    "two checkouts of one payer never overlap and make one subscription",
    twoCheckoutsOfOnePayer,
  ],
  [
    "a live reservation of another is waited for and refused with 55P03",
    waitRunsOut,
  ],
  [
    "an expired reservation is taken at once and the old token does not release the new one",
    expiredIsTaken,
  ],
  ["an operation that throws releases and keeps its own error", thrownReleases],
  ["a take that wrote and lost its answer is still released", lostTakeReleases],
  [
    "a release that fails changes neither the result nor the error",
    failedReleaseChangesNothing,
  ],
  ["reservations ended for more than a day are removed", oldLeftoversGo],
  [
    "only the billing role reaches the table, row security forced",
    onlyBillingReaches,
  ],
  ["another payer does not wait", anotherPayerGoesOn],
];

async function main() {
  const branch = requiredEnvironment("POLARIS_SALES_GATE_BRANCH");
  assert.match(branch, gateBranchPattern);
  const adminUrl = requiredEnvironment("POLARIS_SALES_GATE_DATABASE_URL");
  const parsedAdminUrl = new URL(adminUrl);
  assert.match(parsedAdminUrl.hostname, disposableHostPattern);
  assert.doesNotMatch(parsedAdminUrl.hostname, poolerPattern);

  const admin = createDatabase(adminUrl, { maxConnections: 2 }).pool;
  const roles: string[] = [];
  const stores: Store[] = [];
  const { warn } = console;
  const warnings: Context["warnings"] = [];
  const tests: string[] = [];
  const failures: string[] = [];
  const newLogin = async (kind: string, group: string, limit: number) => {
    const role = `polaris_reservation_${kind}_${randomUUID().replaceAll("-", "")}`;
    const password = randomBytes(24).toString("hex");
    await admin.query(
      `CREATE ROLE "${role}" WITH LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT ${limit} PASSWORD '${password}'`
    );
    roles.push(role);
    await admin.query(`GRANT "${group}" TO "${role}"`);
    return temporaryRuntimeUrl(adminUrl, role, password);
  };

  try {
    const server = await admin.query<{
      database_name: string;
      server_version_num: string;
    }>(
      "SELECT current_database() AS database_name, current_setting('server_version_num') AS server_version_num"
    );
    const [serverRow] = server.rows;
    assert.ok(serverRow);
    assert.equal(serverRow.database_name, expectedDatabase);
    assert.ok(Number(serverRow.server_version_num) >= 180_000);
    const migrations = await admin.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations"
    );
    assert.equal(Number(migrations.rows[0]?.count), journalMigrationCount());

    const billingUrl = await newLogin("many", "polaris_billing_runtime", -1);
    const oneConnectionUrl = await newLogin(
      "one",
      "polaris_billing_runtime",
      1
    );
    const runtimeUrl = await newLogin("app", runtimeRole, -1);
    const pair: [Store, Store] = [
      createBillingStore(billingUrl),
      createBillingStore(billingUrl),
    ];
    stores.push(...pair);
    // the store's warnings reach the console as one object each
    console.warn = (line: { event: string }) => {
      warnings.push({ event: line.event, fields: JSON.stringify(line) });
    };

    for (const [name, section] of SECTIONS) {
      warnings.length = 0;
      try {
        // biome-ignore lint/performance/noAwaitInLoops: One section at a time, on the same stores.
        await section({
          admin,
          billingUrl,
          oneConnectionUrl,
          runtimeUrl,
          stores: pair,
          warnings,
        });
        tests.push(name);
      } catch (error: unknown) {
        failures.push(`${name}: ${redactedFailure(error).split("\n")[0]}`);
      }
    }
    for (const failure of failures) {
      console.error(`FAILED ${failure}`);
    }
    assert.equal(failures.length, 0, `${failures.length} section(s) failed`);
    console.log(
      JSON.stringify(
        {
          branch,
          database: expectedDatabase,
          gate: "billing-payer-reservation",
          status: "passed",
          tests,
        },
        null,
        2
      )
    );
  } finally {
    console.warn = warn;
    await Promise.all(stores.map((store) => store.close()));
    for (const role of roles) {
      // biome-ignore lint/performance/noAwaitInLoops: One login at a time.
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
    }
    await admin.end();
  }
}

await main().catch((error: unknown) => {
  console.error(redactedFailure(error));
  process.exit(1);
});
