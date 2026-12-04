import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Client, type PoolClient } from "pg";
import { createDatabase } from "../src/client";
import {
  inRolledBackTransaction,
  rollbackAndRelease,
  withGateRole,
} from "./gate-roles";
import {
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
 * The pictures of the entry screen, the database part (ADR 0108), on a real PostgreSQL 18: at most five active ones
 * by the database itself, two objects per picture with their size, key and digest checks, the five audited functions
 * of the Admin (add with replay and conflict, reorder with the version, remove with compaction, mark the cleanup,
 * list), the three audit types, and the privileges: only the Admin runtime executes the functions, the owner of the
 * Admin reaches the tables by column, and no tenant, catalog or ERP role reaches anything.
 */
const expectedDatabase =
  process.env.POLARIS_GATE_DATABASE ??
  process.env.POLARIS_SALES_GATE_DATABASE ??
  "neondb";

const limitMessage = /entry_art_limit/;
const adminOwner = "polaris_admin_owner";
const adminRuntime = "polaris_admin_runtime";
const catalogRuntime = "polaris_catalog_runtime";
const functionNames = [
  "admin_entry_art_add",
  "admin_entry_art_list",
  "admin_entry_art_mark_object_deleted",
  "admin_entry_art_remove",
  "admin_entry_art_reorder",
];
const addSignature =
  "public.admin_entry_art_add(uuid, uuid, text, text, text, integer, integer, integer, bytea, text, integer, integer, integer, bytea)";
const functionSignatures = [
  addSignature,
  "public.admin_entry_art_list(uuid)",
  "public.admin_entry_art_mark_object_deleted(uuid, uuid)",
  "public.admin_entry_art_remove(uuid, uuid, bigint)",
  "public.admin_entry_art_reorder(uuid, uuid[], bigint)",
];

interface Spec {
  contentType: string;
  focus: string;
  id: string;
  largeBytes: number;
  largeHeight: number;
  largeKey: string;
  largeSha: Buffer;
  largeWidth: number;
  position: number | null;
  removedAt: string | null;
  smallBytes: number;
  smallHeight: number;
  smallKey: string;
  smallSha: Buffer;
  smallWidth: number;
}

function spec(overrides: Partial<Spec> = {}): Spec {
  const id = overrides.id ?? randomUUID();
  const extension = overrides.contentType === "image/webp" ? "webp" : "jpg";
  return {
    contentType: "image/jpeg",
    focus: "center",
    id,
    largeBytes: 300_000,
    largeHeight: 1500,
    largeKey: `entry-art/v1/${id}/${randomUUID()}-large.${extension}`,
    largeSha: randomBytes(32),
    largeWidth: 1200,
    position: 0,
    removedAt: null,
    smallBytes: 120_000,
    smallHeight: 1000,
    smallKey: `entry-art/v1/${id}/${randomUUID()}-small.${extension}`,
    smallSha: randomBytes(32),
    smallWidth: 800,
    ...overrides,
  };
}

function addValues(principal: string, art: Spec): unknown[] {
  return [
    principal,
    art.id,
    art.focus,
    art.contentType,
    art.largeKey,
    art.largeWidth,
    art.largeHeight,
    art.largeBytes,
    art.largeSha,
    art.smallKey,
    art.smallWidth,
    art.smallHeight,
    art.smallBytes,
    art.smallSha,
  ];
}

const directInsertSql = `INSERT INTO public.platform_entry_art
  (id, focus, content_type, large_key, large_width, large_height, large_bytes, large_sha256,
   small_key, small_width, small_height, small_bytes, small_sha256, position, created_by, removed_at, removed_by)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`;

function directValues(art: Spec, principal: string): unknown[] {
  return [
    art.id,
    art.focus,
    art.contentType,
    art.largeKey,
    art.largeWidth,
    art.largeHeight,
    art.largeBytes,
    art.largeSha,
    art.smallKey,
    art.smallWidth,
    art.smallHeight,
    art.smallBytes,
    art.smallSha,
    art.position,
    principal,
    art.removedAt,
    art.removedAt === null ? null : principal,
  ];
}

interface Context {
  add: (principal: string, art: Spec) => Promise<Record<string, unknown>>;
  asAdmin: <T>(operation: (client: Client) => Promise<T>) => Promise<T>;
  asOwnerRole: <T>(
    work: (client: PoolClient) => Promise<T>,
    commit?: boolean
  ) => Promise<T>;
  auditCount: (principal: string, type: string) => Promise<number>;
  call: (
    principal: string | null,
    statement: string,
    values: unknown[]
  ) => Promise<Record<string, unknown>>;
  catalogUrl: string;
  disabled: string;
  expectMessage: (
    operation: () => Promise<unknown>,
    message: string,
    label: string
  ) => Promise<void>;
  operator: string;
  owner: ReturnType<typeof createDatabase>;
  reset: () => Promise<void>;
  rows: () => Promise<
    { id: string; position: number | null; removed: boolean }[]
  >;
  tenantUrl: string;
  tests: string[];
  version: () => Promise<number>;
}

async function expectRefusedAs(
  url: string,
  statement: string,
  values: unknown[],
  label: string
) {
  await expectSqlState(
    async () => {
      const client = new Client({
        connectionString: url,
        connectionTimeoutMillis: 5000,
      });
      await client.connect();
      try {
        await client.query(statement, values);
      } finally {
        await client.end();
      }
    },
    "42501",
    label
  );
}

async function fillFive(ctx: Context): Promise<Spec[]> {
  const pictures: Spec[] = [];
  for (let index = 0; index < 5; index += 1) {
    const art = spec({ position: index });
    // biome-ignore lint/performance/noAwaitInLoops: each add takes the next position of the one before it.
    await ctx.add(ctx.operator, art);
    pictures.push(art);
  }
  return pictures;
}

async function sectionPrincipal(ctx: Context) {
  const art = spec();
  const unknown = randomUUID();
  for (const who of [null, ctx.disabled, unknown]) {
    const label =
      who === null ? "no principal" : "a principal that is not active";
    // biome-ignore lint/performance/noAwaitInLoops: each case is a transaction of its own.
    await expectSqlState(
      () => ctx.add(who as string, art),
      "42501",
      `add: ${label}`
    );
    await expectSqlState(
      () =>
        ctx.call(
          who,
          "SELECT public.admin_entry_art_list($1::uuid) AS result",
          []
        ),
      "42501",
      `list: ${label}`
    );
    await expectSqlState(
      () =>
        ctx.call(
          who,
          "SELECT public.admin_entry_art_reorder($1::uuid, $2::uuid[], $3::bigint) AS result",
          [[], 0]
        ),
      "42501",
      `reorder: ${label}`
    );
    await expectSqlState(
      () =>
        ctx.call(
          who,
          "SELECT public.admin_entry_art_remove($1::uuid, $2::uuid, $3::bigint) AS result",
          [art.id, 0]
        ),
      "42501",
      `remove: ${label}`
    );
    await expectSqlState(
      () =>
        ctx.call(
          who,
          "SELECT public.admin_entry_art_mark_object_deleted($1::uuid, $2::uuid) AS result",
          [art.id]
        ),
      "42501",
      `mark_object_deleted: ${label}`
    );
  }
  assert.equal((await ctx.rows()).length, 0);
  assert.equal(await ctx.version(), 0);
  ctx.tests.push(
    "every one of the five functions starts by requiring an active principal: none, a disabled one and an unknown one are refused with 42501 and nothing is written"
  );
}

async function sectionAdd(ctx: Context) {
  const first = spec({ focus: "top", position: 0 });
  const added = await ctx.add(ctx.operator, first);
  assert.deepEqual(
    {
      id: added.id,
      position: added.position,
      replay: added.replay,
      version: added.version,
    },
    { id: first.id, position: 0, replay: false, version: 1 }
  );
  const second = spec({ position: 1 });
  assert.equal((await ctx.add(ctx.operator, second)).position, 1);
  assert.equal(await ctx.version(), 2);
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.added"), 2);
  const audit = await ctx.owner.pool.query(
    "SELECT actor, detail, entity_id, entity_type, organization_id, principal_id, support_case_id FROM public.platform_audit_events WHERE event_type = 'entry_art.added' AND entity_id = $1",
    [first.id]
  );
  assert.deepEqual(audit.rows, [
    {
      actor: "principal",
      detail: null,
      entity_id: first.id,
      entity_type: "entry_art",
      organization_id: null,
      principal_id: ctx.operator,
      support_case_id: null,
    },
  ]);
  const stored = await ctx.owner.pool.query(
    "SELECT focus, content_type, large_sha256 = $2 AS large_same, created_by FROM public.platform_entry_art WHERE id = $1",
    [first.id, first.largeSha]
  );
  assert.deepEqual(stored.rows, [
    {
      content_type: "image/jpeg",
      created_by: ctx.operator,
      focus: "top",
      large_same: true,
    },
  ]);
  ctx.tests.push(
    "add puts the picture at the next position, bumps the version, records entry_art.added with the id as entity and no store, case or detail, and keeps the focus and the digests it received"
  );

  const replay = await ctx.add(
    ctx.operator,
    spec({ id: first.id, largeSha: first.largeSha, smallSha: first.smallSha })
  );
  assert.deepEqual(
    {
      largeKey: replay.largeKey,
      replay: replay.replay,
      version: replay.version,
    },
    { largeKey: first.largeKey, replay: true, version: 2 }
  );
  assert.equal(await ctx.version(), 2);
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.added"), 2);
  assert.equal((await ctx.rows()).length, 2);
  ctx.tests.push(
    "the same id with the same two digests is a replay: the row that exists comes back with its own keys, no new version, no new audit and no new row"
  );

  await ctx.expectMessage(
    () =>
      ctx.add(
        ctx.operator,
        spec({
          id: first.id,
          largeSha: randomBytes(32),
          smallSha: first.smallSha,
        })
      ),
    "entry_art_conflict",
    "the same id with another large digest"
  );
  await ctx.expectMessage(
    () =>
      ctx.add(
        ctx.operator,
        spec({
          id: first.id,
          largeSha: first.largeSha,
          smallSha: randomBytes(32),
        })
      ),
    "entry_art_conflict",
    "the same id with another small digest"
  );
  const reusedKey = spec({ largeKey: first.largeKey });
  await ctx.expectMessage(
    () => ctx.add(ctx.operator, reusedKey),
    "entry_art_conflict",
    "a large key already used by another picture"
  );
  const crossedKey = spec({ smallKey: second.largeKey });
  await ctx.expectMessage(
    () => ctx.add(ctx.operator, crossedKey),
    "entry_art_conflict",
    "a small key equal to the large key of another picture"
  );
  assert.equal(await ctx.version(), 2);
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.added"), 2);
  ctx.tests.push(
    "the same id with either digest changed, and a key already held by another picture (as large or as small), are entry_art_conflict and change nothing"
  );

  await ctx.expectMessage(
    () =>
      ctx.call(
        ctx.operator,
        `SELECT public.admin_entry_art_add($1::uuid, NULL, 'center', 'image/jpeg', 'x', 1200, 1500, 1, $2::bytea, 'y', 800, 1000, 1, $2::bytea) AS result`,
        [randomBytes(32)]
      ),
    "invalid_entry_art",
    "a null id"
  );
  ctx.tests.push("a null id or digest is refused before anything is read");
}

async function sectionLimit(ctx: Context) {
  await ctx.reset();
  const pictures = await fillFive(ctx);
  assert.equal(await ctx.version(), 5);
  await ctx.expectMessage(
    () => ctx.add(ctx.operator, spec({ position: 5 })),
    "entry_art_limit",
    "the sixth picture"
  );
  assert.equal((await ctx.rows()).length, 5);
  assert.equal(await ctx.version(), 5);
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.added"), 5);
  ctx.tests.push(
    "the sixth active picture is entry_art_limit, with no row, no version and no audit"
  );

  for (const position of [0, 4]) {
    // biome-ignore lint/performance/noAwaitInLoops: each case is a transaction of its own.
    await expectSqlState(
      () =>
        ctx.asOwnerRole(
          (client) =>
            client.query(
              directInsertSql,
              directValues(spec({ position }), ctx.operator)
            ),
          true
        ),
      "23505",
      `a sixth active row by direct SQL at position ${position}`,
      "platform_entry_art_position_unique"
    );
  }
  await expectSqlState(
    () =>
      ctx.asOwnerRole((client) =>
        client.query(
          directInsertSql,
          directValues(spec({ position: 5 }), ctx.operator)
        )
      ),
    "23514",
    "position 5",
    "platform_entry_art_position_allowed"
  );
  await expectSqlState(
    () =>
      ctx.asOwnerRole((client) =>
        client.query(
          directInsertSql,
          directValues(spec({ position: null }), ctx.operator)
        )
      ),
    "23514",
    "an active row with no position",
    "platform_entry_art_removal_coherent"
  );
  await expectSqlState(
    () =>
      ctx.asOwnerRole((client) =>
        client.query(
          directInsertSql,
          directValues(
            spec({ position: 0, removedAt: "2026-01-01T00:00:00Z" }),
            ctx.operator
          )
        )
      ),
    "23514",
    "a removed row that kept a position",
    "platform_entry_art_removal_coherent"
  );
  assert.equal((await ctx.rows()).length, 5);
  ctx.tests.push(
    "the ceiling is the database's: a sixth active row by direct SQL, as the owner of the Admin, fails at commit on the unique position (0 and 4 tried), position 5 and an active row without a position fail their checks, and so does a removed row that kept one"
  );

  await ctx.reset();
  for (let index = 0; index < 4; index += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: the four are added one after the other.
    await ctx.add(ctx.operator, spec({ position: index }));
  }
  const outcomes = await Promise.allSettled([
    ctx.add(ctx.operator, spec({ position: 4 })),
    ctx.add(ctx.operator, spec({ position: 4 })),
  ]);
  assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
  const refused = outcomes.find((o) => o.status === "rejected");
  assert.match(String((refused as PromiseRejectedResult).reason), limitMessage);
  assert.equal((await ctx.rows()).length, 5);
  assert.equal(await ctx.version(), 5);
  ctx.tests.push(
    "two adds at the same time with four active: one wins the fifth place and the other is entry_art_limit (the state row is the lock)"
  );
  return pictures;
}

async function sectionReorder(ctx: Context) {
  await ctx.reset();
  const pictures = await fillFive(ctx);
  const ids = pictures.map((p) => p.id);
  const reorder = (principal: string, order: string[], version: number) =>
    ctx.call(
      principal,
      "SELECT public.admin_entry_art_reorder($1::uuid, $2::uuid[], $3::bigint) AS result",
      [order, version]
    );
  const reversed = [...ids].reverse();
  const done = await reorder(ctx.operator, reversed, 5);
  assert.deepEqual(done, { changed: true, version: 6 });
  assert.deepEqual(
    (await ctx.rows()).map((row) => row.id),
    reversed
  );
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.reordered"), 1);
  const audit = await ctx.owner.pool.query(
    "SELECT DISTINCT entity_id, entity_type, detail FROM public.platform_audit_events WHERE event_type = 'entry_art.reordered' AND principal_id = $1",
    [ctx.operator]
  );
  assert.deepEqual(audit.rows, [
    { detail: null, entity_id: null, entity_type: "entry_art" },
  ]);
  ctx.tests.push(
    "reorder with the right version rewrites every position (a swap inside one UPDATE, which the deferred unique allows), bumps the version and records entry_art.reordered"
  );

  assert.deepEqual(await reorder(ctx.operator, reversed, 6), {
    changed: false,
    version: 6,
  });
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.reordered"), 1);
  ctx.tests.push(
    "the same order again changes nothing: no new version and no audit"
  );

  await ctx.expectMessage(
    () => reorder(ctx.operator, ids, 5),
    "entry_art_stale",
    "an old version"
  );
  await ctx.expectMessage(
    () => reorder(ctx.operator, [ids[0] as string], 5),
    "entry_art_stale",
    "an old version with a wrong set (the version is checked first)"
  );
  assert.deepEqual(
    (await ctx.rows()).map((row) => row.id),
    reversed
  );
  assert.equal(await ctx.version(), 6);
  ctx.tests.push(
    "reorder with an old version is entry_art_stale, checked before the set, and the order stays"
  );

  const unknown = randomUUID();
  const invalid: [string, (string | null)[]][] = [
    ["an incomplete set", ids.slice(0, 4)],
    ["an empty set", []],
    ["a repeated id", [ids[0], ids[0], ids[1], ids[2], ids[3]] as string[]],
    ["an unknown id in place of one", [...ids.slice(0, 4), unknown]],
    ["one more than the active set", [...ids, unknown]],
    [
      "far more ids than the ceiling",
      Array.from({ length: 100 }, () => randomUUID()),
    ],
    ["a null among the ids", [...ids.slice(0, 4), null]],
  ];
  for (const [label, order] of invalid) {
    // biome-ignore lint/performance/noAwaitInLoops: one refusal at a time, the state is read after all of them.
    await ctx.expectMessage(
      () => reorder(ctx.operator, order as string[], 6),
      "entry_art_invalid_order",
      label
    );
  }
  assert.deepEqual(
    (await ctx.rows()).map((row) => row.id),
    reversed
  );
  assert.equal(await ctx.version(), 6);
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.reordered"), 1);
  ctx.tests.push(
    "anything but exactly the active set, each id once (incomplete, empty, repeated, unknown, extra, a null), is entry_art_invalid_order and changes nothing"
  );

  await ctx.call(
    ctx.operator,
    "SELECT public.admin_entry_art_remove($1::uuid, $2::uuid, $3::bigint) AS result",
    [ids[0], 6]
  );
  await ctx.expectMessage(
    () => reorder(ctx.operator, reversed, 7),
    "entry_art_invalid_order",
    "a removed picture in the set"
  );
  ctx.tests.push("a removed picture is not part of the set to reorder");
}

async function sectionRemove(ctx: Context) {
  await ctx.reset();
  const pictures = await fillFive(ctx);
  const ids = pictures.map((p) => p.id);
  const remove = (id: string, version: number) =>
    ctx.call(
      ctx.operator,
      "SELECT public.admin_entry_art_remove($1::uuid, $2::uuid, $3::bigint) AS result",
      [id, version]
    );
  assert.deepEqual(await remove(ids[1] as string, 5), {
    changed: true,
    id: ids[1],
    version: 6,
  });
  const afterFirst = await ctx.rows();
  assert.deepEqual(
    afterFirst.filter((row) => !row.removed),
    [ids[0], ids[2], ids[3], ids[4]].map((id, position) => ({
      id,
      position,
      removed: false,
    }))
  );
  assert.deepEqual(
    afterFirst.filter((row) => row.removed),
    [{ id: ids[1], position: null, removed: true }]
  );
  const marks = await ctx.owner.pool.query(
    "SELECT removed_by, object_deleted_at FROM public.platform_entry_art WHERE id = $1",
    [ids[1]]
  );
  assert.deepEqual(marks.rows, [
    { object_deleted_at: null, removed_by: ctx.operator },
  ]);
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.removed"), 1);
  const audit = await ctx.owner.pool.query(
    "SELECT entity_id, entity_type, detail FROM public.platform_audit_events WHERE event_type = 'entry_art.removed' AND principal_id = $1 AND entity_id = $2",
    [ctx.operator, ids[1]]
  );
  assert.deepEqual(audit.rows, [
    { detail: null, entity_id: ids[1], entity_type: "entry_art" },
  ]);
  ctx.tests.push(
    "remove is logical (the row stays with who and when, no position), the others close the gap in order, the version moves and entry_art.removed names the picture"
  );

  assert.deepEqual(await remove(ids[1] as string, 5), {
    changed: false,
    id: ids[1],
    version: 6,
  });
  assert.deepEqual(await remove(ids[1] as string, 6), {
    changed: false,
    id: ids[1],
    version: 6,
  });
  assert.equal(await ctx.version(), 6);
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.removed"), 1);
  ctx.tests.push(
    "removing a picture twice changes nothing, with the old version of the first call or the current one: no version, no audit"
  );

  await ctx.expectMessage(
    () => remove(ids[0] as string, 5),
    "entry_art_stale",
    "an old version on an active picture"
  );
  await ctx.expectMessage(
    () => remove(randomUUID(), 6),
    "entry_art_not_found",
    "an unknown id"
  );
  assert.equal((await ctx.rows()).filter((row) => !row.removed).length, 4);
  ctx.tests.push(
    "remove with an old version is entry_art_stale and an unknown id is entry_art_not_found, with nothing changed"
  );

  await remove(ids[4] as string, 6);
  await remove(ids[0] as string, 7);
  assert.deepEqual(
    (await ctx.rows()).filter((row) => !row.removed),
    [ids[2], ids[3]].map((id, position) => ({ id, position, removed: false }))
  );
  const replacement = await ctx.add(ctx.operator, spec({ position: 2 }));
  assert.equal(replacement.position, 2);
  await ctx.add(ctx.operator, spec({ position: 3 }));
  await ctx.add(ctx.operator, spec({ position: 4 }));
  await ctx.expectMessage(
    () => ctx.add(ctx.operator, spec()),
    "entry_art_limit",
    "the sixth after removals"
  );
  assert.equal((await ctx.rows()).filter((row) => !row.removed).length, 5);
  ctx.tests.push(
    "removed places are free again (the next add takes the next position of the compacted set) and the ceiling still holds"
  );
}

async function sectionCleanup(ctx: Context) {
  await ctx.reset();
  const pictures = await fillFive(ctx);
  const [keep, gone] = pictures as [Spec, Spec];
  const mark = (id: string) =>
    ctx.call(
      ctx.operator,
      "SELECT public.admin_entry_art_mark_object_deleted($1::uuid, $2::uuid) AS result",
      [id]
    );
  await ctx.expectMessage(
    () => mark(keep.id),
    "entry_art_not_removed",
    "an active picture"
  );
  await ctx.expectMessage(
    () => mark(randomUUID()),
    "entry_art_not_found",
    "an unknown id"
  );
  await ctx.call(
    ctx.operator,
    "SELECT public.admin_entry_art_remove($1::uuid, $2::uuid, $3::bigint) AS result",
    [gone.id, 5]
  );
  const versionBefore = await ctx.version();
  const audits = await ctx.auditCount(ctx.operator, "entry_art.removed");
  const listed = (await ctx.call(
    ctx.operator,
    "SELECT public.admin_entry_art_list($1::uuid) AS result",
    []
  )) as {
    images: { id: string; position: number }[];
    pendingCleanup: { id: string; largeKey: string; smallKey: string }[];
    version: number;
  };
  assert.deepEqual(listed.pendingCleanup, [
    { id: gone.id, largeKey: gone.largeKey, smallKey: gone.smallKey },
  ]);
  assert.deepEqual(await mark(gone.id), { changed: true, id: gone.id });
  const stamp = await ctx.owner.pool.query(
    "SELECT object_deleted_at::text AS at FROM public.platform_entry_art WHERE id = $1",
    [gone.id]
  );
  assert.ok(stamp.rows[0]?.at);
  assert.deepEqual(await mark(gone.id), { changed: false, id: gone.id });
  const again = await ctx.owner.pool.query(
    "SELECT object_deleted_at::text AS at FROM public.platform_entry_art WHERE id = $1",
    [gone.id]
  );
  assert.equal(again.rows[0]?.at, stamp.rows[0]?.at);
  assert.equal(await ctx.version(), versionBefore);
  assert.equal(await ctx.auditCount(ctx.operator, "entry_art.removed"), audits);
  ctx.tests.push(
    "mark_object_deleted works only on a removed picture (an active one is entry_art_not_removed, an unknown id entry_art_not_found), once (the second call keeps the first instant) and without a new version or audit"
  );

  const after = (await ctx.call(
    ctx.operator,
    "SELECT public.admin_entry_art_list($1::uuid) AS result",
    []
  )) as typeof listed;
  assert.deepEqual(after.pendingCleanup, []);
  assert.equal(after.version, versionBefore);
  assert.deepEqual(
    after.images.map((image) => [image.id, image.position]),
    pictures.filter((p) => p.id !== gone.id).map((p, index) => [p.id, index])
  );
  const first = (after.images[0] ?? {}) as Record<string, unknown>;
  assert.deepEqual(Object.keys(first).sort(), [
    "contentType",
    "createdAt",
    "focus",
    "id",
    "large",
    "position",
    "small",
  ]);
  assert.deepEqual(first.large, {
    bytes: keep.largeBytes,
    height: keep.largeHeight,
    key: keep.largeKey,
    sha256: keep.largeSha.toString("hex"),
    width: keep.largeWidth,
  });
  assert.deepEqual(first.small, {
    bytes: keep.smallBytes,
    height: keep.smallHeight,
    key: keep.smallKey,
    sha256: keep.smallSha.toString("hex"),
    width: keep.smallWidth,
  });
  ctx.tests.push(
    "list returns the version, the active pictures in order with both objects (key, size, bytes, digest in hex) and, apart, the removed ones whose objects are still to be deleted"
  );
}

async function sectionChecks(ctx: Context) {
  await ctx.reset();
  const attempt = async (
    overrides: Partial<Spec>,
    constraint: string,
    label: string
  ) =>
    await expectSqlState(
      () =>
        ctx.asOwnerRole((client) =>
          client.query(
            directInsertSql,
            directValues(spec(overrides), ctx.operator)
          )
        ),
      "23514",
      label,
      constraint
    );
  const accepted = async (overrides: Partial<Spec>) =>
    await ctx.asOwnerRole((client) =>
      client.query(directInsertSql, directValues(spec(overrides), ctx.operator))
    );
  const id = randomUUID();
  const other = randomUUID();
  const attemptId = randomUUID();

  await accepted({});
  await accepted({ largeHeight: 2000, largeWidth: 1600 });
  await accepted({ largeBytes: 1, smallBytes: 1_048_576 });
  await accepted({ largeBytes: 1_048_576, smallBytes: 1 });
  await accepted({ largeHeight: 1501 });
  await accepted({ contentType: "image/webp" });
  for (const focus of ["center", "top", "bottom", "left", "right"]) {
    // biome-ignore lint/performance/noAwaitInLoops: each is a short transaction of its own.
    await accepted({ focus });
  }
  ctx.tests.push(
    "the edges are accepted: 1200 x 1500 and 1600 x 2000, 1 byte and 1 MiB for each file, a rounding of one pixel in the ratio, image/webp with .webp keys and each of the five focus values"
  );

  for (const largeWidth of [1199, 1601, 800]) {
    // biome-ignore lint/performance/noAwaitInLoops: one case at a time, each in its own transaction.
    await attempt(
      { largeHeight: Math.round(largeWidth * 1.25), largeWidth },
      "platform_entry_art_large_size",
      `a large width of ${largeWidth}`
    );
  }
  for (const [largeWidth, largeHeight] of [
    [1200, 1502],
    [1200, 1498],
    [1600, 1998],
    [1200, 1200],
    [1400, 1400],
    [1200, 2000],
    [1600, 1500],
  ] as const) {
    // biome-ignore lint/performance/noAwaitInLoops: one case at a time, each in its own transaction.
    await attempt(
      { largeHeight, largeWidth },
      "platform_entry_art_large_size",
      `a large picture of ${largeWidth} x ${largeHeight} is not 4:5`
    );
  }
  ctx.tests.push(
    "the large picture must be 1200 to 1600 wide and 4:5 (a width of 1199, 1601 or 800, a ratio off by more than the rounding, a square, a height above the range)"
  );

  for (const [smallWidth, smallHeight] of [
    [801, 1000],
    [800, 999],
    [799, 1000],
    [1200, 1500],
    [400, 500],
  ] as const) {
    // biome-ignore lint/performance/noAwaitInLoops: one case at a time, each in its own transaction.
    await attempt(
      { smallHeight, smallWidth },
      "platform_entry_art_small_size",
      `a small picture of ${smallWidth} x ${smallHeight}`
    );
  }
  ctx.tests.push("the small picture is exactly 800 x 1000");

  for (const overrides of [
    { largeBytes: 0 },
    { largeBytes: 1_048_577 },
    { smallBytes: 0 },
    { smallBytes: 1_048_577 },
    { largeBytes: -1 },
  ] as Partial<Spec>[]) {
    // biome-ignore lint/performance/noAwaitInLoops: one case at a time, each in its own transaction.
    await attempt(
      overrides,
      "platform_entry_art_bytes_allowed",
      `bytes ${JSON.stringify(overrides)}`
    );
  }
  for (const overrides of [
    { largeSha: randomBytes(31) },
    { largeSha: randomBytes(33) },
    { smallSha: randomBytes(0) },
    { smallSha: randomBytes(16) },
  ] as Partial<Spec>[]) {
    // biome-ignore lint/performance/noAwaitInLoops: one case at a time, each in its own transaction.
    await attempt(
      overrides,
      "platform_entry_art_sha256_allowed",
      "a digest that is not 32 bytes"
    );
  }
  ctx.tests.push(
    "each file is 1 byte to 1 MiB (0, 1 MiB + 1 and a negative number refused, for the large and the small one) and each digest is exactly 32 bytes"
  );

  const keyCases: [string, Partial<Spec>][] = [
    [
      "a key of another prefix",
      { id, largeKey: `entry-art/v2/${id}/${attemptId}-large.jpg` },
    ],
    ["the manifest as a key", { id, largeKey: "entry-art/v1/manifest.json" }],
    [
      "a key of another picture",
      { id, largeKey: `entry-art/v1/${other}/${attemptId}-large.jpg` },
    ],
    [
      "a small key of another picture",
      { id, smallKey: `entry-art/v1/${other}/${attemptId}-small.jpg` },
    ],
    [
      "a large key named small",
      { id, largeKey: `entry-art/v1/${id}/${attemptId}-small.jpg` },
    ],
    [
      "a small key named large",
      { id, smallKey: `entry-art/v1/${id}/${attemptId}-large.jpg` },
    ],
    [
      "a key with an upper-case id",
      {
        id,
        largeKey: `entry-art/v1/${id.toUpperCase()}/${attemptId}-large.jpg`,
      },
    ],
    [
      "a key with a path out of the folder",
      { id, largeKey: `entry-art/v1/${id}/../${attemptId}-large.jpg` },
    ],
    [
      "a key with something after the extension",
      { id, largeKey: `entry-art/v1/${id}/${attemptId}-large.jpg/x` },
    ],
    [
      "a key with another extension",
      { id, largeKey: `entry-art/v1/${id}/${attemptId}-large.png` },
    ],
    [
      "a JPEG whose keys end in .webp",
      {
        id,
        largeKey: `entry-art/v1/${id}/${attemptId}-large.webp`,
        smallKey: `entry-art/v1/${id}/${attemptId}-small.webp`,
      },
    ],
    [
      "a WebP whose keys end in .jpg",
      {
        contentType: "image/webp",
        id,
        largeKey: `entry-art/v1/${id}/${attemptId}-large.jpg`,
        smallKey: `entry-art/v1/${id}/${attemptId}-small.jpg`,
      },
    ],
    [
      "a WebP with a .jpg large key and a .webp small key",
      {
        contentType: "image/webp",
        id,
        largeKey: `entry-art/v1/${id}/${attemptId}-large.jpg`,
        smallKey: `entry-art/v1/${id}/${attemptId}-small.webp`,
      },
    ],
    [
      "a WebP with a .webp large key and a .jpg small key",
      {
        contentType: "image/webp",
        id,
        largeKey: `entry-art/v1/${id}/${attemptId}-large.webp`,
        smallKey: `entry-art/v1/${id}/${attemptId}-small.jpg`,
      },
    ],
    [
      "a JPEG with a .jpg large key and a .webp small key",
      { id, smallKey: `entry-art/v1/${id}/${attemptId}-small.webp` },
    ],
    ["no key at all", { id, largeKey: "" }],
  ];
  for (const [label, overrides] of keyCases) {
    // biome-ignore lint/performance/noAwaitInLoops: one case at a time, each in its own transaction.
    await attempt(
      { id, ...overrides },
      "platform_entry_art_keys_allowed",
      label
    );
  }
  ctx.tests.push(
    "both keys must be entry-art/v1/<this id>/<attempt>-large|small.<ext>, in lower case, with nothing around, and the extension must match the content type"
  );

  await attempt(
    { focus: "middle" },
    "platform_entry_art_focus_allowed",
    "an unknown focus"
  );
  await attempt(
    { focus: "" },
    "platform_entry_art_focus_allowed",
    "an empty focus"
  );
  await attempt(
    { focus: "Center" },
    "platform_entry_art_focus_allowed",
    "a focus in capitals"
  );
  await attempt(
    { contentType: "image/png" },
    "platform_entry_art_content_type_allowed",
    "image/png"
  );
  await attempt(
    { contentType: "image/gif" },
    "platform_entry_art_content_type_allowed",
    "image/gif"
  );
  ctx.tests.push(
    "focus is one of center, top, bottom, left, right and the content type image/jpeg or image/webp, nothing else"
  );

  await expectSqlState(
    () =>
      ctx.asOwnerRole(async (client) => {
        await client.query(
          directInsertSql,
          directValues(spec({ id, largeKey: "entry-art/v1/x" }), ctx.operator)
        );
      }),
    "23514",
    "a malformed key is also refused by the function path",
    "platform_entry_art_keys_allowed"
  );
  await ctx.expectMessage(
    () => ctx.add(ctx.operator, spec({ focus: "middle" })),
    'new row for relation "platform_entry_art" violates check constraint "platform_entry_art_focus_allowed"',
    "the function path reaches the same check"
  );
  assert.equal((await ctx.rows()).length, 0);
  ctx.tests.push(
    "the function does not loosen the table: a focus the check refuses is refused through admin_entry_art_add too, and nothing stays"
  );
}

async function sectionOwnerPrivileges(ctx: Context) {
  await ctx.reset();
  const art = spec();
  await ctx.add(ctx.operator, art);
  const refused: [string, string, unknown[]][] = [
    [
      "update the large digest",
      "UPDATE public.platform_entry_art SET large_sha256 = $1",
      [randomBytes(32)],
    ],
    [
      "update the large key",
      "UPDATE public.platform_entry_art SET large_key = 'x'",
      [],
    ],
    [
      "update the focus",
      "UPDATE public.platform_entry_art SET focus = 'top'",
      [],
    ],
    [
      "update the creator",
      "UPDATE public.platform_entry_art SET created_by = created_by",
      [],
    ],
    ["delete a picture", "DELETE FROM public.platform_entry_art", []],
    ["truncate the pictures", "TRUNCATE public.platform_entry_art", []],
    ["delete the state", "DELETE FROM public.platform_entry_art_state", []],
    [
      "insert a state row",
      "INSERT INTO public.platform_entry_art_state (singleton, version) VALUES (false, 9)",
      [],
    ],
    [
      "update the singleton column",
      "UPDATE public.platform_entry_art_state SET singleton = true",
      [],
    ],
  ];
  for (const [label, statement, values] of refused) {
    // biome-ignore lint/performance/noAwaitInLoops: one case at a time, each in its own transaction.
    await expectSqlState(
      () => ctx.asOwnerRole((client) => client.query(statement, values)),
      "42501",
      `the owner of the Admin cannot ${label}`
    );
  }
  await expectSqlState(
    () =>
      ctx.asOwnerRole((client) =>
        client.query("UPDATE public.platform_entry_art_state SET version = -1")
      ),
    "23514",
    "a negative version",
    "platform_entry_art_state_version"
  );
  const moved = await ctx.asOwnerRole((client) =>
    client.query(
      "UPDATE public.platform_entry_art SET position = 3 WHERE id = $1",
      [art.id]
    )
  );
  assert.equal(moved.rowCount, 1);
  const owned = await ctx.owner.pool.query(
    "SELECT count(*)::int AS total FROM public.platform_entry_art_state"
  );
  assert.equal(owned.rows[0]?.total, 1);
  await expectSqlState(
    () =>
      ctx.owner.pool.query(
        "INSERT INTO public.platform_entry_art_state (singleton, version) VALUES (false, 0)"
      ),
    "23514",
    "a second state row that is not the singleton",
    "platform_entry_art_state_singleton"
  );
  await expectSqlState(
    () =>
      ctx.owner.pool.query(
        "INSERT INTO public.platform_entry_art_state (singleton, version) VALUES (true, 0)"
      ),
    "23505",
    "a second singleton row"
  );
  ctx.tests.push(
    "the owner of the Admin reads and inserts pictures and updates only position, removal marks and the cleanup mark (not a digest, a key, the focus or the creator), deletes and truncates nothing, and on the state row only the version moves (never below 0): there is one row and it stays one"
  );
}

async function sectionAudit(ctx: Context) {
  const types = await ctx.owner.pool.query<{ event_type: string }>(
    "SELECT DISTINCT event_type FROM public.platform_audit_events WHERE principal_id = $1 AND event_type LIKE 'entry_art.%'",
    [ctx.operator]
  );
  assert.deepEqual(types.rows.map((row) => row.event_type).sort(), [
    "entry_art.added",
    "entry_art.removed",
    "entry_art.reordered",
  ]);
  const insertAudit = (type: string) =>
    ctx.asOwnerRole((client) =>
      client.query(
        "INSERT INTO public.platform_audit_events (principal_id, event_type, entity_type) VALUES ($1, $2, 'entry_art')",
        [ctx.operator, type]
      )
    );
  for (const type of [
    "entry_art.added",
    "entry_art.reordered",
    "entry_art.removed",
  ]) {
    // biome-ignore lint/performance/noAwaitInLoops: one case at a time, each in its own transaction.
    await insertAudit(type);
  }
  await expectSqlState(
    () => insertAudit("entry_art.updated"),
    "23514",
    "an audit type that is not one of the three",
    "platform_audit_events_type_allowed"
  );
  ctx.tests.push(
    "the three audit types were written by the functions (added, reordered, removed) and the check of the audit accepts exactly those three, not entry_art.updated"
  );
}

async function sectionPrivileges(ctx: Context) {
  const catalog = await ctx.owner.pool.query<{
    forced: boolean;
    name: string;
    rls: boolean;
  }>(
    "SELECT c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced FROM pg_class c WHERE c.oid IN ('public.platform_entry_art'::regclass, 'public.platform_entry_art_state'::regclass) ORDER BY 1"
  );
  assert.deepEqual(catalog.rows, [
    { forced: true, name: "platform_entry_art", rls: true },
    { forced: true, name: "platform_entry_art_state", rls: true },
  ]);
  const policies = await ctx.owner.pool.query(
    "SELECT tablename, policyname, cmd, roles::text AS roles, permissive FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('platform_entry_art', 'platform_entry_art_state') ORDER BY 1, 2"
  );
  assert.deepEqual(
    policies.rows.map((row) => [
      row.policyname,
      row.cmd,
      row.roles,
      row.permissive,
    ]),
    [
      [
        "platform_entry_art_admin_owner_insert",
        "INSERT",
        `{${adminOwner}}`,
        "PERMISSIVE",
      ],
      [
        "platform_entry_art_admin_owner_select",
        "SELECT",
        `{${adminOwner}}`,
        "PERMISSIVE",
      ],
      [
        "platform_entry_art_admin_owner_update",
        "UPDATE",
        `{${adminOwner}}`,
        "PERMISSIVE",
      ],
      [
        "platform_entry_art_state_admin_owner_select",
        "SELECT",
        `{${adminOwner}}`,
        "PERMISSIVE",
      ],
      [
        "platform_entry_art_state_admin_owner_update",
        "UPDATE",
        `{${adminOwner}}`,
        "PERMISSIVE",
      ],
    ]
  );
  const tableGrants = await ctx.owner.pool.query(
    `SELECT grantee, table_name, privilege_type
       FROM information_schema.table_privileges
      WHERE table_schema = 'public' AND table_name IN ('platform_entry_art', 'platform_entry_art_state')
        AND grantee <> (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = ('public.' || table_name)::regclass)
      ORDER BY 1, 2, 3`
  );
  assert.deepEqual(
    tableGrants.rows.map(
      (row) => `${row.grantee}:${row.table_name}:${row.privilege_type}`
    ),
    [
      `${adminOwner}:platform_entry_art:INSERT`,
      `${adminOwner}:platform_entry_art:SELECT`,
      `${adminOwner}:platform_entry_art_state:SELECT`,
    ]
  );
  const columnGrants = await ctx.owner.pool.query(
    `SELECT table_name, column_name, privilege_type
       FROM information_schema.column_privileges
      WHERE table_schema = 'public' AND table_name IN ('platform_entry_art', 'platform_entry_art_state')
        AND grantee = $1 AND privilege_type = 'UPDATE'
      ORDER BY table_name COLLATE "C", column_name COLLATE "C"`,
    [adminOwner]
  );
  assert.deepEqual(
    columnGrants.rows.map((row) => `${row.table_name}.${row.column_name}`),
    [
      "platform_entry_art.object_deleted_at",
      "platform_entry_art.position",
      "platform_entry_art.removed_at",
      "platform_entry_art.removed_by",
      "platform_entry_art_state.version",
    ]
  );
  ctx.tests.push(
    "both tables have row security enabled and forced, five policies (all for the Admin owner and nobody else) and the exact grants: select and insert on the pictures, select on the state, update by column"
  );

  const roles = await ctx.owner.pool.query<{ rolname: string }>(
    "SELECT rolname FROM pg_roles WHERE rolname LIKE 'polaris%' AND NOT rolcanlogin AND rolname <> $1 ORDER BY 1",
    [adminOwner]
  );
  assert.ok(roles.rows.length >= 6, "the polaris roles were not found");
  const reaching: string[] = [];
  for (const { rolname } of roles.rows) {
    // biome-ignore lint/performance/noAwaitInLoops: a few dozen cheap catalog reads.
    const probe = await ctx.owner.pool.query<{ reaches: boolean }>(
      `SELECT (has_table_privilege($1, 'public.platform_entry_art', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR has_any_column_privilege($1, 'public.platform_entry_art', 'SELECT,INSERT,UPDATE,REFERENCES')
          OR has_table_privilege($1, 'public.platform_entry_art_state', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR has_any_column_privilege($1, 'public.platform_entry_art_state', 'SELECT,INSERT,UPDATE,REFERENCES')) AS reaches`,
      [rolname]
    );
    if (probe.rows[0]?.reaches) {
      reaching.push(rolname);
    }
  }
  assert.deepEqual(reaching, []);
  const executing: string[] = [];
  for (const { rolname } of roles.rows) {
    for (const signature of functionSignatures) {
      // biome-ignore lint/performance/noAwaitInLoops: a few dozen cheap catalog reads.
      const probe = await ctx.owner.pool.query<{ ok: boolean }>(
        "SELECT has_function_privilege($1, $2::regprocedure, 'EXECUTE') AS ok",
        [rolname, signature]
      );
      if (probe.rows[0]?.ok) {
        executing.push(`${rolname}:${signature}`);
      }
    }
  }
  assert.deepEqual(
    executing.sort(),
    functionSignatures
      .map((signature) => `${adminRuntime}:${signature}`)
      .sort(),
    "only the Admin runtime executes the functions"
  );
  ctx.tests.push(
    `no other polaris role (${roles.rows.length} found) reaches either table, by table or by column, and among them only ${adminRuntime} executes any of the five functions`
  );

  const functions = await ctx.owner.pool.query(
    `SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef, p.proconfig::text AS config,
            EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0) AS public_execute
       FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'admin\\_entry\\_art\\_%'
      ORDER BY 1`
  );
  assert.deepEqual(
    functions.rows.map((row) => row.proname),
    functionNames
  );
  for (const row of functions.rows) {
    assert.equal(row.owner, adminOwner, `${row.proname} owner`);
    assert.equal(row.prosecdef, true, `${row.proname} is SECURITY DEFINER`);
    assert.equal(
      row.config,
      '{"search_path=pg_catalog, public, pg_temp"}',
      `${row.proname} search_path`
    );
    assert.equal(row.public_execute, false, `${row.proname} not for PUBLIC`);
  }
  ctx.tests.push(
    "exactly five admin_entry_art_* functions exist, each SECURITY DEFINER of the Admin owner with search_path pg_catalog, public, pg_temp and no EXECUTE for PUBLIC"
  );

  const tables = ["platform_entry_art", "platform_entry_art_state"];
  for (const [label, url] of [
    [runtimeRole, ctx.tenantUrl],
    [catalogRuntime, ctx.catalogUrl],
  ] as const) {
    for (const table of tables) {
      // biome-ignore lint/performance/noAwaitInLoops: a few short logins, one after the other.
      await expectRefusedAs(
        url,
        `SELECT * FROM public.${table}`,
        [],
        `${label} reads ${table}`
      );
      await expectRefusedAs(
        url,
        `INSERT INTO public.${table} DEFAULT VALUES`,
        [],
        `${label} writes ${table}`
      );
    }
    await expectRefusedAs(
      url,
      "SELECT public.admin_entry_art_list($1::uuid)",
      [ctx.operator],
      `${label} lists`
    );
    await expectRefusedAs(
      url,
      "SELECT public.admin_entry_art_remove($1::uuid, $2::uuid, 0)",
      [ctx.operator, randomUUID()],
      `${label} removes`
    );
    await expectRefusedAs(
      url,
      "SELECT public.admin_entry_art_reorder($1::uuid, ARRAY[]::uuid[], 0)",
      [ctx.operator],
      `${label} reorders`
    );
    await expectRefusedAs(
      url,
      "SELECT public.admin_entry_art_mark_object_deleted($1::uuid, $2::uuid)",
      [ctx.operator, randomUUID()],
      `${label} marks`
    );
    const art = spec();
    await expectRefusedAs(
      url,
      "SELECT public.admin_entry_art_add($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::bytea, $10, $11, $12, $13, $14::bytea)",
      addValues(ctx.operator, art),
      `${label} adds`
    );
  }
  for (const table of tables) {
    // biome-ignore lint/performance/noAwaitInLoops: one short login per table.
    await ctx.asAdmin(async (client) => {
      await expectSqlState(
        () => client.query(`SELECT * FROM public.${table}`),
        "42501",
        `the Admin runtime reads ${table} directly`
      );
    });
    await ctx.asAdmin(async (client) => {
      await expectSqlState(
        () =>
          client.query(
            table === "platform_entry_art"
              ? "UPDATE public.platform_entry_art SET position = 1"
              : "UPDATE public.platform_entry_art_state SET version = 1"
          ),
        "42501",
        `the Admin runtime writes ${table} directly`
      );
    });
  }
  ctx.tests.push(
    `as real logins: the ERP runtime (${runtimeRole}) and the catalog runtime (${catalogRuntime}) are refused (42501) on both tables, for reading and writing, and on each of the five functions; the Admin runtime itself reaches the tables only through the functions`
  );
}

async function run() {
  const branch = requiredEnvironment("POLARIS_SALES_GATE_BRANCH");
  assert.match(branch, gateBranchPattern);
  const adminUrl = requiredEnvironment("POLARIS_SALES_GATE_DATABASE_URL");
  const parsedAdminUrl = new URL(adminUrl);
  assert.match(parsedAdminUrl.hostname, disposableHostPattern);
  assert.doesNotMatch(parsedAdminUrl.hostname, poolerPattern);

  const owner = createDatabase(adminUrl, { maxConnections: 6 });
  const logins: string[] = [];
  const tests: string[] = [];
  const audited = new Map<string, number>();
  const totalAudit = async (who: string, type: string) => {
    const result = await owner.pool.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM public.platform_audit_events WHERE principal_id = $1 AND event_type = $2",
      [who, type]
    );
    return result.rows[0]?.total ?? 0;
  };
  const reset = async () => {
    await owner.pool.query("DELETE FROM public.platform_entry_art");
    await owner.pool.query(
      "UPDATE public.platform_entry_art_state SET version = 0"
    );
    for (const key of audited.keys()) {
      const [who, type] = key.split("|") as [string, string];
      // biome-ignore lint/performance/noAwaitInLoops: three reads.
      audited.set(key, await totalAudit(who, type));
    }
  };

  try {
    const server = await owner.pool.query<{
      database_name: string;
      server_version: string;
      server_version_num: string;
    }>(
      "SELECT current_database() AS database_name, current_setting('server_version') AS server_version, current_setting('server_version_num') AS server_version_num"
    );
    const [serverRow] = server.rows;
    assert.ok(serverRow);
    assert.equal(serverRow.database_name, expectedDatabase);
    assert.ok(Number(serverRow.server_version_num) >= 180_000);
    const migrations = await owner.pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations"
    );
    assert.equal(Number(migrations.rows[0]?.count), journalMigrationCount());
    const seeded = await owner.pool.query(
      "SELECT singleton, version::int AS version FROM public.platform_entry_art_state"
    );
    assert.deepEqual(seeded.rows, [{ singleton: true, version: 0 }]);
    tests.push(
      "disposable direct connection is PostgreSQL 18 with every migration replayed from scratch, and the state row was seeded at version 0"
    );

    const newLogin = async (group: string, prefix: string) => {
      const name = `${prefix}_${randomUUID().replaceAll("-", "")}`;
      const password = randomBytes(24).toString("hex");
      await owner.pool.query(
        `CREATE ROLE "${name}" WITH LOGIN INHERIT PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`
      );
      logins.push(name);
      await owner.pool.query(`GRANT "${group}" TO "${name}"`);
      return temporaryRuntimeUrl(adminUrl, name, password);
    };
    const adminLoginUrl = await newLogin(
      adminRuntime,
      "polaris_art_gate_admin"
    );
    const tenantUrl = await newLogin(runtimeRole, "polaris_art_gate_erp");
    const catalogUrl = await newLogin(catalogRuntime, "polaris_art_gate_cat");

    const principal = async (status: string) => {
      const inserted = await owner.pool.query<{ id: string }>(
        "INSERT INTO public.platform_principals (issuer, subject, role, status, email_snapshot) VALUES ('https://polaris-gate.cloudflareaccess.com', $1, 'platform_owner', $2, 'art@example.com') RETURNING id",
        [`sub-${randomUUID()}`, status]
      );
      return inserted.rows[0]?.id as string;
    };
    const operator = await principal("active");
    const disabled = await principal("disabled");
    for (const type of [
      "entry_art.added",
      "entry_art.reordered",
      "entry_art.removed",
    ]) {
      audited.set(`${operator}|${type}`, 0);
    }

    const asAdmin = async <T>(operation: (client: Client) => Promise<T>) => {
      const client = new Client({
        connectionString: adminLoginUrl,
        connectionTimeoutMillis: 5000,
      });
      await client.connect();
      try {
        return await operation(client);
      } finally {
        await client.end();
      }
    };
    const call: Context["call"] = (who, statement, values) =>
      asAdmin(async (client) => {
        const result = await client.query<{ result: Record<string, unknown> }>(
          statement,
          [who, ...values]
        );
        return result.rows[0]?.result as Record<string, unknown>;
      });
    const context: Context = {
      add: (who, art) =>
        asAdmin(async (client) => {
          const result = await client.query<{
            result: Record<string, unknown>;
          }>(
            "SELECT public.admin_entry_art_add($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::bytea, $10, $11, $12, $13, $14::bytea) AS result",
            addValues(who, art)
          );
          return result.rows[0]?.result as Record<string, unknown>;
        }),
      asAdmin,
      asOwnerRole: async (work, commit = false) => {
        const client = await owner.pool.connect();
        try {
          if (commit) {
            await client.query("BEGIN");
            const result = await withGateRole(client, adminOwner, () =>
              work(client)
            );
            await client.query("COMMIT");
            return result;
          }
          return await inRolledBackTransaction(client, () =>
            withGateRole(client, adminOwner, () => work(client))
          );
        } finally {
          await rollbackAndRelease(client);
        }
      },
      auditCount: async (who, type) => {
        const key = `${who}|${type}`;
        if (!audited.has(key)) {
          audited.set(key, 0);
        }
        return (await totalAudit(who, type)) - (audited.get(key) ?? 0);
      },
      call,
      catalogUrl,
      disabled,
      expectMessage: async (operation, message, label) => {
        await assert.rejects(
          operation,
          (error: unknown) => {
            assert.equal(
              error instanceof Error ? error.message : String(error),
              message,
              label
            );
            return true;
          },
          label
        );
      },
      operator,
      owner,
      reset,
      rows: async () => {
        const result = await owner.pool.query<{
          id: string;
          position: number | null;
          removed: boolean;
        }>(
          "SELECT id, position::int AS position, removed_at IS NOT NULL AS removed FROM public.platform_entry_art ORDER BY removed_at NULLS FIRST, position, created_at, id"
        );
        return result.rows;
      },
      tenantUrl,
      tests,
      version: async () => {
        const result = await owner.pool.query<{ version: number }>(
          "SELECT version::int AS version FROM public.platform_entry_art_state"
        );
        return result.rows[0]?.version ?? -1;
      },
    };

    await reset();
    await sectionPrincipal(context);
    await sectionAdd(context);
    await sectionLimit(context);
    await sectionReorder(context);
    await sectionRemove(context);
    await sectionCleanup(context);
    await sectionChecks(context);
    await sectionOwnerPrivileges(context);
    await sectionAudit(context);
    await sectionPrivileges(context);

    console.log(`gate-note: ${tests.length} cases passed (entry art)`);
    console.log(
      JSON.stringify(
        {
          branch,
          database: serverRow.database_name,
          serverVersion: serverRow.server_version,
          status: "passed",
          tests,
        },
        null,
        2
      )
    );
  } finally {
    await reset().catch(() => undefined);
    for (const role of logins) {
      // biome-ignore lint/performance/noAwaitInLoops: Cleanups, in order.
      await owner.pool.query(`DROP ROLE IF EXISTS "${role}"`);
    }
    await owner.pool.end();
  }
}

run().catch((error: unknown) => {
  console.error(`Entry art PostgreSQL gate failed (${redactedFailure(error)})`);
  process.exitCode = 1;
});
