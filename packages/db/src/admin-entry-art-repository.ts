import { raised } from "./database-refusal";
import type { AdminQueryable } from "./platform-principal-repository";

/**
 * The pictures of the entry screen as the Admin reaches them (ADR 0108): one call per operation to a
 * `SECURITY DEFINER` function of the Admin owner, which checks the operator, serializes the commands on the version of
 * the set and writes the audit. The Admin role reads no table. A refusal of a function is an `EntryArtRefusedError`
 * with a stable code; anything else (a violated check carries the refused row) stays a raw error for the log only.
 */

const RAISED = "P0001";
const REFUSALS = [
  "entry_art_conflict",
  "entry_art_invalid_order",
  "entry_art_limit",
  "entry_art_not_found",
  "entry_art_stale",
] as const;

export type EntryArtRefusal = (typeof REFUSALS)[number];
export type EntryArtFocus = "bottom" | "center" | "left" | "right" | "top";

export class EntryArtRefusedError extends Error {
  readonly code: EntryArtRefusal;

  constructor(code: EntryArtRefusal, options?: ErrorOptions) {
    super(code, options);
    this.code = code;
    this.name = "EntryArtRefusedError";
  }
}

export interface EntryArtFile {
  bytes: number;
  height: number;
  key: string;
  /** Hex, of the sanitized file. */
  sha256: string;
  width: number;
}

export interface EntryArtImage {
  createdAt: string;
  focus: EntryArtFocus;
  id: string;
  large: EntryArtFile;
  position: number;
  small: EntryArtFile;
}

/** The active pictures in order, the version of the set and the removed ones whose objects are still in the bucket. */
export interface EntryArtSet {
  images: EntryArtImage[];
  pendingCleanup: { id: string; largeKey: string; smallKey: string }[];
  version: number;
}

export interface NewEntryArt {
  focus: EntryArtFocus;
  id: string;
  large: EntryArtFile;
  small: EntryArtFile;
}

export interface AddedEntryArt {
  /** Null when the replayed picture was already removed. */
  position: number | null;
  /** The same id with the same two digests was already there: nothing was written, and its keys are the first ones. */
  replay: boolean;
  version: number;
}

async function call(
  client: AdminQueryable,
  text: string,
  values: unknown[]
): Promise<Record<string, unknown>> {
  let answer: unknown;
  try {
    const { rows } = await client.query(text, values);
    answer = rows[0]?.result;
  } catch (error: unknown) {
    const code = REFUSALS.find((refusal) => raised(error, RAISED, refusal));
    if (code !== undefined) {
      throw new EntryArtRefusedError(code, { cause: error });
    }
    throw error;
  }
  if (typeof answer !== "object" || answer === null) {
    throw new Error("entry_art_unreadable");
  }
  return answer as Record<string, unknown>;
}

function versionOf(answer: Record<string, unknown>): number {
  if (!Number.isSafeInteger(answer.version)) {
    throw new Error("entry_art_unreadable");
  }
  return answer.version as number;
}

export async function listEntryArt(
  client: AdminQueryable,
  principalId: string
): Promise<EntryArtSet> {
  const answer = await call(
    client,
    // `clock_timestamp() AS at` is not read: it makes the statement one a caching pooler cannot answer from a copy,
    // which would hand an old version to the command that follows
    "SELECT public.admin_entry_art_list($1::uuid) AS result, pg_catalog.clock_timestamp() AS at",
    [principalId]
  );
  if (!(Array.isArray(answer.images) && Array.isArray(answer.pendingCleanup))) {
    throw new Error("entry_art_unreadable");
  }
  return {
    images: answer.images as EntryArtImage[],
    pendingCleanup: answer.pendingCleanup as EntryArtSet["pendingCleanup"],
    version: versionOf(answer),
  };
}

export async function addEntryArt(
  client: AdminQueryable,
  principalId: string,
  { focus, id, large, small }: NewEntryArt
): Promise<AddedEntryArt> {
  const answer = await call(
    client,
    `SELECT public.admin_entry_art_add(
       $1::uuid, $2::uuid, $3::text, 'image/jpeg',
       $4::text, $5::integer, $6::integer, $7::integer, pg_catalog.decode($8::text, 'hex'),
       $9::text, $10::integer, $11::integer, $12::integer, pg_catalog.decode($13::text, 'hex')
     ) AS result`,
    [
      principalId,
      id,
      focus,
      large.key,
      large.width,
      large.height,
      large.bytes,
      large.sha256,
      small.key,
      small.width,
      small.height,
      small.bytes,
      small.sha256,
    ]
  );
  return {
    position: answer.position as number | null,
    replay: answer.replay === true,
    version: versionOf(answer),
  };
}

/** Sets the order; `ids` is exactly the active set. Returns the version in force. */
export async function reorderEntryArt(
  client: AdminQueryable,
  principalId: string,
  ids: readonly string[],
  expectedVersion: number
): Promise<number> {
  return versionOf(
    await call(
      client,
      "SELECT public.admin_entry_art_reorder($1::uuid, $2::uuid[], $3::bigint) AS result",
      [principalId, ids, expectedVersion]
    )
  );
}

/** Removes a picture (one already removed comes back unchanged). Returns the version in force. */
export async function removeEntryArt(
  client: AdminQueryable,
  principalId: string,
  id: string,
  expectedVersion: number
): Promise<number> {
  return versionOf(
    await call(
      client,
      "SELECT public.admin_entry_art_remove($1::uuid, $2::uuid, $3::bigint) AS result",
      [principalId, id, expectedVersion]
    )
  );
}

/** Records that the two objects of a removed picture left the bucket. */
export async function markEntryArtObjectDeleted(
  client: AdminQueryable,
  principalId: string,
  id: string
): Promise<void> {
  await call(
    client,
    "SELECT public.admin_entry_art_mark_object_deleted($1::uuid, $2::uuid) AS result",
    [principalId, id]
  );
}
