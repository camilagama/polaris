import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";

/**
 * What was typed in the fields of a section that saves one value per variant (the SKU, the list price), before the
 * one button of the section sends it. A draft remembers the saved text it started from (`base`): if that changed from
 * elsewhere (the warning's "Limpar SKU da variante padrão", a reload of the variants), the draft is stale and the
 * field shows what is saved.
 */
interface FieldDraft {
  base: string;
  text: string;
}

export type FieldDrafts = Readonly<Record<string, FieldDraft>>;

/** What the field of a variant shows: what was typed over the saved text, or the saved text. */
export function draftText(
  drafts: FieldDrafts,
  id: string,
  saved: string
): string {
  const draft = drafts[id];
  return draft !== undefined && draft.base === saved ? draft.text : saved;
}

/** The ids of the variants whose field holds a text other than the saved one, in the order of the list. */
export function changedIds(
  drafts: FieldDrafts,
  rows: readonly { id: string; saved: string }[]
): string[] {
  return rows
    .filter((row) => draftText(drafts, row.id, row.saved) !== row.saved)
    .map((row) => row.id);
}

export function withDraft(
  drafts: FieldDrafts,
  id: string,
  saved: string,
  text: string
): FieldDrafts {
  return { ...drafts, [id]: { base: saved, text } };
}

export function withoutDraft(drafts: FieldDrafts, id: string): FieldDrafts {
  const { [id]: _dropped, ...rest } = drafts;
  return rest;
}

/** How a section says that its save went: one value, several, or none that the server saw as a change. */
export function savedSectionText(
  changed: number,
  one: string,
  several: string
): string {
  if (changed === 0) {
    return NOTHING_CHANGED_TEXT;
  }
  return changed === 1 ? one : several;
}

interface SavedVariant {
  changed: boolean;
  configuration: { productVersion: number };
}

export interface SaveRun<Row> {
  /** How many of the saves the server saw as a change. */
  changed: number;
  /** The row the run stopped at, with what went wrong; `null` when every row was sent. */
  failed: { error: unknown; row: Row } | null;
}

/**
 * Sends the rows one after the other: each answer brings the version of the product, and the next one is sent with
 * it (two at once would both carry the old version and the second would be refused). The run stops at the first
 * failure and says where; what was saved before it stays saved.
 */
export async function saveOneAfterAnother<Row, Result extends SavedVariant>(
  rows: readonly Row[],
  firstVersion: number,
  send: (row: Row, expectedVersion: number) => Promise<Result>,
  onSaved: (row: Row, result: Result) => void
): Promise<SaveRun<Row>> {
  let version = firstVersion;
  let changed = 0;
  for (const row of rows) {
    try {
      // biome-ignore lint/performance/noAwaitInLoops: each save needs the version the previous answer brought
      const result = await send(row, version);
      version = result.configuration.productVersion;
      changed += result.changed ? 1 : 0;
      onSaved(row, result);
    } catch (error: unknown) {
      return { changed, failed: { error, row } };
    }
  }
  return { changed, failed: null };
}
