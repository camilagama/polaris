// biome-ignore-all lint/performance/noAwaitInLoops: a gate runs its probes strictly one at a time, for a clear failure
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  operatorCancelRenewal,
  refundCurrentPeriod,
} from "@polaris/billing/operator-commands";
import type {
  BillingProviderPort,
  RefundOptions,
} from "@polaris/billing/provider-port";
import {
  BillingCommandInProgressError,
  type BillingStore,
  createBillingStore,
} from "@polaris/db/billing-store";
import { createDatabase } from "@polaris/db/client";
import type { BillingFact } from "@polaris/domain/billing/facts";
import {
  createTenantFixture,
  disposableHostPattern,
  gateBranchPattern,
  journalMigrationCount,
  poolerPattern,
  redactedFailure,
  requiredEnvironment,
  type TenantFixture,
  temporaryRuntimeUrl,
} from "../../../packages/db/scripts/sales-gate-support";
import {
  type OwnerCommandDependencies,
  OwnerCommandProviderFailure,
  OwnerCommandRefusal,
  ownerCancelRenewal,
  ownerOpenOverduePayment,
  ownerRequestRefund,
} from "../src/server/billing/owner-commands";

/**
 * The organization's command reservation (`withOrganizationLock`, ADR 0066 and 0104) on a real PostgreSQL 18, with the
 * real billing store and inbox and a fake provider: the owner's three commands and the operator's two need one
 * connection of the billing role and hold none while the provider is called; two refunds of one store make one refund
 * and the second is refused at once; an expired reservation is taken and its old holder cannot release the new one; a
 * command whose 45 s ran out in the database calls no provider; a webhook of the store is applied while a command waits
 * for the provider; a release that fails changes nothing of the answer; another store does not wait. Every section runs
 * and every failure is reported: each one uses its own stores.
 */
const expectedDatabase =
  process.env.POLARIS_GATE_DATABASE ??
  process.env.POLARIS_SALES_GATE_DATABASE ??
  "neondb";

const TABLE = "billing_payer_reservations";
const TAKE = `INSERT INTO public.${TABLE}`;
const DAY = 86_400_000;
const PAGE = "https://sandbox.asaas.com/i/command-reservation-gate";

/** The key the store derives for a store's reservation: 8 hex digits, never the UUID. */
const keyOf = (organizationId: string) =>
  createHash("sha256")
    .update(`polaris.billing.organization:${organizationId.toLowerCase()}`)
    .digest("hex")
    .slice(0, 8);

type Admin = ReturnType<typeof createDatabase>["pool"];
type Store = BillingStore;

interface FakeProvider {
  calls: string[];
  /** Runs inside each call to the provider, before it answers. */
  during: (call: string) => Promise<void>;
  port: BillingProviderPort;
  refunds: number;
}

/** One live subscription and its charge in force; nothing leaves the process. */
function fakeProvider(): FakeProvider {
  const provider = {
    calls: [] as string[],
    during: () => Promise.resolve(),
    refunds: 0,
  } as unknown as FakeProvider;
  let refunded = false;
  const called = async (call: string) => {
    provider.calls.push(call);
    await provider.during(call);
  };
  provider.port = {
    cancelRenewal: async () => {
      await called("cancelRenewal");
      return "cancelled";
    },
    discardCheckout: () => Promise.resolve("discarded"),
    hasSubscription: () => Promise.resolve(true),
    overduePaymentPage: async () => {
      await called("overduePaymentPage");
      return PAGE;
    },
    prepareSubscription: () => Promise.reject(new Error("not in this gate")),
    provider: "asaas",
    readState: () => Promise.resolve([]),
    refundCurrentPeriod: async (
      _providerRef: string,
      _now: Date,
      _subscriptionId: string | null,
      _charge: unknown,
      options?: RefundOptions
    ) => {
      // as the adapter: only a charge not yet being refunded is offered
      if (refunded) {
        return "nothing_to_refund";
      }
      await options?.beforeRefund?.({ amount: "24.90" });
      provider.refunds += 1;
      await called("refund");
      refunded = true;
      return "refund_requested";
    },
    refundsEnabled: true,
  } as BillingProviderPort;
  return provider;
}

interface Context {
  admin: Admin;
  billing: Store;
  /** The same on a login the server lets open one connection only. */
  newOneConnectionStore: () => Store;
  /** A store of its own isolate (its own count of command locks) on the login with many connections. */
  newStore: () => Store;
  paidStore: (label: string) => Promise<PaidStore>;
  /** The warnings the stores logged since the section began. */
  warnings: { event: string; fields: string }[];
}

interface PaidStore {
  organizationId: string;
  providerRef: string;
  tenant: TenantFixture;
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

async function reservationOf(admin: Admin, organizationId: string) {
  const found = await admin.query<{ lives_for: string; token: string }>(
    `SELECT token, extract(epoch FROM expires_at - now())::text AS lives_for FROM public.${TABLE} WHERE payer_lock_key = $1`,
    [keyOf(organizationId)]
  );
  return found.rows[0] ?? null;
}

const ownerDependencies = (
  provider: FakeProvider,
  store: Store
): OwnerCommandDependencies => ({ portFor: () => provider.port, store });

const operatorRefund = (
  provider: FakeProvider,
  store: Store,
  organizationId: string
) =>
  refundCurrentPeriod(
    { portFor: () => provider.port, store },
    {
      decision: { actor: "admin:gate", reason: "Cliente pediu por e-mail" },
      expectedAmount: "24.90",
      organizationId,
      requestId: randomUUID(),
    }
  );

/** A fact through the real inbox, as a webhook would bring it. */
async function applyFact(
  store: Store,
  target: { organizationId: string; providerRef: string },
  fact: BillingFact
) {
  const stored = await store.recordEvent({
    fact,
    organizationId: target.organizationId,
    provider: "asaas",
    providerEventId: `command-reservation-gate-${randomUUID()}`,
    providerRef: target.providerRef,
  });
  return await store.processEvent(stored.id, await store.databaseNow());
}

async function oneConnectionIsEnough({
  admin,
  billing,
  newOneConnectionStore,
  paidStore,
}: Context) {
  const store = newOneConnectionStore();
  const overdue = await paidStore("overdue");
  const failed = await applyFact(billing, overdue, {
    occurredAt: await billing.databaseNow(),
    type: "charge_failed",
  });
  assert.equal(failed.status, "applied");
  assert.equal(
    (await billing.readRecord(overdue.organizationId))?.state,
    "grace"
  );
  const commands: [
    string,
    PaidStore,
    (provider: FakeProvider, target: PaidStore) => Promise<unknown>,
    unknown,
  ][] = [
    [
      "owner cancels the renewal",
      await paidStore("owner cancel"),
      async (provider, { organizationId }) =>
        (
          await ownerCancelRenewal(ownerDependencies(provider, store), {
            organizationId,
            requestId: randomUUID(),
          })
        ).response.result,
      "cancelled",
    ],
    [
      "owner asks for the refund",
      await paidStore("owner refund"),
      async (provider, { organizationId }) =>
        (
          await ownerRequestRefund(ownerDependencies(provider, store), {
            organizationId,
            requestId: randomUUID(),
          })
        ).response.result,
      "refund_requested",
    ],
    [
      "owner opens the overdue payment",
      overdue,
      async (provider, { organizationId }) =>
        (
          await ownerOpenOverduePayment(ownerDependencies(provider, store), {
            organizationId,
            requestId: randomUUID(),
          })
        ).response.url,
      PAGE,
    ],
    [
      "operator cancels the renewal",
      await paidStore("operator cancel"),
      (provider, { organizationId }) =>
        operatorCancelRenewal(
          { portFor: () => provider.port, store },
          {
            commandId: randomUUID(),
            decision: {
              actor: "admin:gate",
              reason: "Cliente pediu por e-mail",
            },
            organizationId,
          }
        ),
      "cancelled",
    ],
    [
      "operator refunds",
      await paidStore("operator refund"),
      (provider, { organizationId }) =>
        operatorRefund(provider, store, organizationId),
      "refund_requested",
    ],
  ];
  const failures: string[] = [];
  for (const [label, target, command, expected] of commands) {
    const provider = fakeProvider();
    let free = 0;
    // the login's only connection answers while the provider is called: no transaction holds it
    provider.during = async () => {
      await store.databaseNow();
      free += 1;
    };
    try {
      assert.equal(await command(provider, target), expected);
      assert.ok(provider.calls.length > 0, "the provider was never called");
      assert.equal(
        free,
        provider.calls.length,
        "the connection was held during a call to the provider"
      );
      assert.equal(await reservationOf(admin, target.organizationId), null);
    } catch (error: unknown) {
      failures.push(`${label}: ${redactedFailure(error).split("\n")[0]}`);
    }
  }
  for (const failure of failures) {
    console.error(`FAILED command: ${failure}`);
  }
  assert.equal(failures.length, 0, `${failures.length} command(s) failed`);
}

async function twoRefundsMakeOne({ admin, newStore, paidStore }: Context) {
  const stores = [newStore(), newStore()] as const;
  const race = async (
    provider: FakeProvider,
    command: (store: Store) => Promise<unknown>
  ) => {
    const start = deferred();
    const answered = deferred();
    // the refund holds until the other request is answered: one that waits for it is seen by its time
    provider.during = async (call) => {
      if (call === "refund") {
        await Promise.race([answered.promise, sleep(8000)]);
      }
    };
    const attempts = stores.map(async (store) => {
      await start.promise;
      const began = performance.now();
      try {
        const value = await command(store);
        return { error: null, ms: performance.now() - began, value };
      } catch (error: unknown) {
        return { error, ms: performance.now() - began, value: null };
      } finally {
        answered.resolve();
      }
    });
    start.resolve();
    return await within(
      Promise.all(attempts),
      20_000,
      "the two refunds never ended"
    );
  };

  for (const actor of ["operator", "owner"] as const) {
    const target = await paidStore(`two ${actor} refunds`);
    const provider = fakeProvider();
    const outcomes = await race(provider, (store) =>
      actor === "operator"
        ? operatorRefund(provider, store, target.organizationId)
        : ownerRequestRefund(ownerDependencies(provider, store), {
            organizationId: target.organizationId,
            requestId: randomUUID(),
          })
    );
    assert.equal(provider.refunds, 1, `${actor}: refunded more than once`);
    // the one that loses never waits for the one that holds
    const quickest = Math.min(...outcomes.map((outcome) => outcome.ms));
    assert.ok(quickest < 1000, `${actor}: answered after ${quickest} ms`);
    const refused = outcomes.filter((outcome) => outcome.error !== null);
    assert.equal(refused.length, 1, `${actor}: one request is refused`);
    const [second] = refused;
    assert.ok(second);
    if (actor === "operator") {
      assert.ok(second.error instanceof BillingCommandInProgressError);
    } else {
      assert.ok(second.error instanceof OwnerCommandRefusal);
      assert.equal(second.error.code, "command_in_progress");
    }
    assert.equal(await reservationOf(admin, target.organizationId), null);
  }
}

async function expiredIsTaken({ admin, newStore, warnings }: Context) {
  const first = newStore();
  const second = newStore();
  // no organization row: the reservation has no foreign key
  const organizationId = randomUUID();
  const firstIn = deferred();
  const firstOut = deferred();
  const secondIn = deferred();
  const secondOut = deferred();
  const old = first.withOrganizationLock(organizationId, async () => {
    firstIn.resolve();
    await firstOut.promise;
    return "old";
  });
  let taking: Promise<string> | undefined;
  try {
    await within(firstIn.promise, 5000, "the first command never got in");
    const taken = await reservationOf(admin, organizationId);
    assert.ok(taken, "no reservation under the key of the store");
    const lives = Number(taken.lives_for);
    assert.ok(lives > 100 && lives <= 120, `lives for ${lives} s`);
    await assert.rejects(
      () =>
        second.withOrganizationLock(organizationId.toUpperCase(), () =>
          Promise.resolve("ran")
        ),
      BillingCommandInProgressError
    );
    assert.equal(
      (await reservationOf(admin, organizationId))?.token,
      taken.token,
      "the refused command touched the reservation"
    );
    // the first command's time ran out while its operation still runs
    await admin.query(
      `UPDATE public.${TABLE} SET expires_at = now() - interval '1 second' WHERE payer_lock_key = $1`,
      [keyOf(organizationId)]
    );
    taking = second.withOrganizationLock(organizationId, async () => {
      secondIn.resolve();
      await secondOut.promise;
      return "new";
    });
    await within(secondIn.promise, 5000, "an expired reservation was refused");
    const renewed = await reservationOf(admin, organizationId);
    assert.ok(renewed && renewed.token !== taken.token);
    assert.ok(Number(renewed.lives_for) > 100);
    firstOut.resolve();
    assert.equal(await old, "old");
    assert.equal(
      (await reservationOf(admin, organizationId))?.token,
      renewed.token,
      "the old token released the new command's reservation"
    );
    assert.deepEqual(
      warnings.map((warning) => warning.event),
      ["billing_command_reservation_lost"]
    );
    assert.ok(
      !warnings.some(
        (warning) =>
          warning.fields.includes(keyOf(organizationId)) ||
          warning.fields.includes(organizationId)
      )
    );
  } finally {
    firstOut.resolve();
    secondOut.resolve();
    await Promise.allSettled([old, taking]);
  }
  assert.equal(await taking, "new");
  assert.equal(await reservationOf(admin, organizationId), null);
}

/** The 45 s start before the reservation: a database that eats them leaves no call to the provider. */
async function spentBudgetCallsNothing({
  billing,
  newStore,
  paidStore,
}: Context) {
  const real = newStore();
  let elapsed = 0;
  // the database eats the 45 s while the organization is being reserved: a budget started any later does not see it
  const slow: Store = {
    ...real,
    withOrganizationLock: (organizationId, operation) => {
      elapsed += 46_000;
      return real.withOrganizationLock(organizationId, operation);
    },
  };
  const dependencies = (provider: FakeProvider): OwnerCommandDependencies => ({
    ...ownerDependencies(provider, slow),
    elapsedMs: () => elapsed,
  });
  const run = async (
    label: string,
    command: (provider: FakeProvider) => Promise<unknown>
  ) => {
    const provider = fakeProvider();
    await assert.rejects(
      () => command(provider),
      OwnerCommandProviderFailure,
      label
    );
    assert.deepEqual(provider.calls, [], `${label}: the provider was called`);
  };
  const cancel = await paidStore("late cancel");
  await run("cancel", (provider) =>
    ownerCancelRenewal(dependencies(provider), {
      organizationId: cancel.organizationId,
      requestId: randomUUID(),
    })
  );
  const refund = await paidStore("late refund");
  await run("refund", (provider) =>
    ownerRequestRefund(dependencies(provider), {
      organizationId: refund.organizationId,
      requestId: randomUUID(),
    })
  );
  const overdue = await paidStore("late overdue");
  await applyFact(billing, overdue, {
    occurredAt: await billing.databaseNow(),
    type: "charge_failed",
  });
  await run("overdue payment", (provider) =>
    ownerOpenOverduePayment(dependencies(provider), {
      organizationId: overdue.organizationId,
      requestId: randomUUID(),
    })
  );
  // with the renewal already cancelled, the refund is the only call left: it is not made either
  const cancelled = await paidStore("late refund of a cancelled renewal");
  await applyFact(billing, cancelled, {
    occurredAt: await billing.databaseNow(),
    type: "subscription_cancelled",
  });
  const onlyRefund = fakeProvider();
  const outcome = await ownerRequestRefund(dependencies(onlyRefund), {
    organizationId: cancelled.organizationId,
    requestId: randomUUID(),
  });
  assert.equal(outcome.response.result, "refund_pending");
  assert.deepEqual(onlyRefund.calls, []);
}

async function webhookGoesOn({ newOneConnectionStore, paidStore }: Context) {
  const store = newOneConnectionStore();
  const target = await paidStore("webhook during a command");
  const provider = fakeProvider();
  const called = deferred();
  const answer = deferred();
  provider.during = async () => {
    called.resolve();
    await answer.promise;
  };
  const command = ownerCancelRenewal(ownerDependencies(provider, store), {
    organizationId: target.organizationId,
    requestId: randomUUID(),
  });
  const settled = command.catch(() => undefined);
  try {
    await within(
      Promise.race([called.promise, command]),
      5000,
      "the command never reached the provider"
    );
    const applied = await within(
      applyFact(store, target, {
        occurredAt: await store.databaseNow(),
        type: "charge_failed",
      }),
      5000,
      "the webhook waited for the command"
    );
    assert.equal(applied.status, "applied");
  } finally {
    answer.resolve();
    await settled;
  }
  assert.equal((await command).response.result, "cancelled");
}

async function thrownReleases({ admin, newStore }: Context) {
  const store = newStore();
  const organizationId = randomUUID();
  const failure = new Error("command reservation gate operation");
  await assert.rejects(
    () =>
      store.withOrganizationLock(organizationId, () => Promise.reject(failure)),
    (error: unknown) => error === failure
  );
  assert.equal(await reservationOf(admin, organizationId), null);
  assert.equal(
    await store.withOrganizationLock(organizationId, () =>
      Promise.resolve("again")
    ),
    "again"
  );
}

/** A take that wrote its row and whose answer never arrived: the release still removes it. */
async function lostTakeReleases({ admin, newStore }: Context) {
  const store = newStore();
  const organizationId = randomUUID();
  const lost = new Error("command reservation gate lost answer");
  let ran = false;
  let taken = 0;
  // the stores' pools are of the same class as the gate's
  const prototype = Object.getPrototypeOf(admin) as {
    query: (...args: unknown[]) => Promise<{ rows: unknown[] }>;
  };
  const original = prototype.query;
  prototype.query = function (this: unknown, ...args: unknown[]) {
    const answered = Reflect.apply(original, this, args) as ReturnType<
      typeof original
    >;
    const [text] = args;
    return typeof text === "string" && text.includes(TAKE)
      ? answered.then((result) => {
          taken += result.rows.length;
          throw lost;
        })
      : answered;
  };
  try {
    await assert.rejects(
      () =>
        store.withOrganizationLock(organizationId, () => {
          ran = true;
          return Promise.resolve();
        }),
      (error: unknown) => error === lost
    );
  } finally {
    prototype.query = original;
  }
  assert.equal(taken, 1, "the take never wrote its row");
  assert.equal(ran, false);
  assert.equal(await reservationOf(admin, organizationId), null);
}

async function failedReleaseChangesNothing({
  admin,
  newStore,
  warnings,
}: Context) {
  const store = newStore();
  const answered = randomUUID();
  const thrown = randomUUID();
  const failure = new Error("command reservation gate operation");
  await admin.query(
    `REVOKE DELETE ON public.${TABLE} FROM polaris_billing_runtime`
  );
  try {
    assert.equal(
      await store.withOrganizationLock(answered, () => Promise.resolve("kept")),
      "kept"
    );
    await assert.rejects(
      () => store.withOrganizationLock(thrown, () => Promise.reject(failure)),
      (error: unknown) => error === failure
    );
  } finally {
    await admin.query(
      `GRANT DELETE ON public.${TABLE} TO polaris_billing_runtime`
    );
  }
  const failed = warnings.filter(
    (warning) => warning.event === "billing_command_reservation_release_failed"
  );
  assert.equal(failed.length, 2);
  assert.ok(failed.every((warning) => warning.fields.includes("42501")));
  for (const organizationId of [answered, thrown]) {
    assert.ok(
      !warnings.some(
        (warning) =>
          warning.fields.includes(keyOf(organizationId)) ||
          warning.fields.includes(organizationId)
      )
    );
    // the validity is what ends them
    await admin.query(`DELETE FROM public.${TABLE} WHERE payer_lock_key = $1`, [
      keyOf(organizationId),
    ]);
  }
}

async function anotherStoreGoesOn({ newStore }: Context) {
  const first = newStore();
  const second = newStore();
  const entered = deferred();
  const release = deferred();
  const holding = first.withOrganizationLock(randomUUID(), async () => {
    entered.resolve();
    await release.promise;
  });
  try {
    await within(entered.promise, 5000, "the first command never got in");
    assert.equal(
      await within(
        second.withOrganizationLock(randomUUID(), () =>
          Promise.resolve("other")
        ),
        5000,
        "another store waited"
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
    "the owner's three commands and the operator's two need one connection and hold none during the provider",
    oneConnectionIsEnough,
  ],
  [
    "two refunds of one store make one refund and the second is refused at once",
    twoRefundsMakeOne,
  ],
  [
    "a live reservation refuses, an expired one is taken and the old token does not release the new one",
    expiredIsTaken,
  ],
  [
    "a command whose 45 s ran out in the database calls no provider",
    spentBudgetCallsNothing,
  ],
  [
    "a webhook of the store is applied while a command waits for the provider",
    webhookGoesOn,
  ],
  ["an operation that throws releases and keeps its own error", thrownReleases],
  ["a take that wrote and lost its answer is still released", lostTakeReleases],
  [
    "a release that fails changes neither the result nor the error",
    failedReleaseChangesNothing,
  ],
  ["another store does not wait", anotherStoreGoesOn],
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
  const newLogin = async (kind: string, limit: number) => {
    const role = `polaris_command_${kind}_${randomUUID().replaceAll("-", "")}`;
    const password = randomBytes(24).toString("hex");
    await admin.query(
      `CREATE ROLE "${role}" WITH LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT ${limit} PASSWORD '${password}'`
    );
    roles.push(role);
    await admin.query(`GRANT "polaris_billing_runtime" TO "${role}"`);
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

    const billingUrl = await newLogin("many", -1);
    const oneConnectionUrl = await newLogin("one", 1);
    const storeOf = (url: string) => {
      const created = createBillingStore(url, { commandLocks: { held: 0 } });
      stores.push(created);
      return created;
    };
    const billing = storeOf(billingUrl);
    let oneConnection: Store | undefined;
    const suffix = randomUUID().slice(0, 8);

    /** A store paid by card yesterday, monthly, its record giving Pro. */
    const paidStore = async (label: string): Promise<PaidStore> => {
      const tenant = await createTenantFixture(
        admin,
        `command reservation ${label} ${suffix}`,
        "America/Sao_Paulo",
        "free"
      );
      const providerRef = `cmd-${suffix}-${randomUUID().slice(0, 8)}`;
      const firstChargeAt = new Date(
        (await billing.databaseNow()).getTime() - DAY
      );
      const target = {
        organizationId: tenant.organizationId,
        providerRef,
        tenant,
      };
      await billing.attachProvider(
        tenant.organizationId,
        "asaas",
        providerRef,
        {
          firstChargeOn: firstChargeAt.toISOString().slice(0, 10),
          priceAmount: "24.90",
          priceId: "pro-1",
        }
      );
      const paid = await applyFact(billing, target, {
        amount: { currency: "BRL", value: "24.90" },
        cycleMonths: 1,
        occurredAt: firstChargeAt,
        periodEndsAt: new Date(firstChargeAt.getTime() + 30 * DAY),
        type: "charge_succeeded",
      });
      assert.equal(paid.status, "applied", `${label}: the charge applies`);
      return target;
    };
    // the store's warnings reach the console as one object each
    console.warn = (line: { event: string }) => {
      warnings.push({ event: line.event, fields: JSON.stringify(line) });
    };

    for (const [name, section] of SECTIONS) {
      warnings.length = 0;
      try {
        await section({
          admin,
          billing,
          // one pool for the login's only connection, in every section
          newOneConnectionStore: () => {
            oneConnection ??= storeOf(oneConnectionUrl);
            return oneConnection;
          },
          newStore: () => storeOf(billingUrl),
          paidStore,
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
          gate: "billing-command-reservation",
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
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
    }
    await admin.end();
  }
}

await main().catch((error: unknown) => {
  console.error(redactedFailure(error));
  process.exit(1);
});
