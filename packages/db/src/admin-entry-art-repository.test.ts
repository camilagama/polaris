import { describe, expect, it, vi } from "vitest";
import {
  addEntryArt,
  EntryArtRefusedError,
  listEntryArt,
  markEntryArtObjectDeleted,
  removeEntryArt,
  reorderEntryArt,
} from "./admin-entry-art-repository";
import type { AdminQueryable } from "./platform-principal-repository";

const PRINCIPAL = "0199a0a0-0000-7000-8000-00000000000a";
const ID = "0199a0a0-0000-7000-8000-000000000001";
const FUNCTION = /public\.(\w+)\(/;

function clientReturning(result: unknown) {
  const query = vi.fn((_text: string, _values: unknown[]) =>
    Promise.resolve({ rows: [{ result }] })
  );
  return { client: { query } as AdminQueryable, query };
}

const clientFailing = (error: unknown): AdminQueryable => ({
  query: () => Promise.reject(error),
});
const raisedBy = (message: string, code = "P0001") =>
  Object.assign(new Error(message), { code });

const file = (size: string, width: number, height: number) => ({
  bytes: 1000,
  height,
  key: `key-${size}`,
  sha256: size.repeat(8),
  width,
});
const picture = {
  focus: "left" as const,
  id: ID,
  large: file("large", 1200, 1500),
  small: file("small", 800, 1000),
};

describe("the entry art repository", () => {
  it("adds a JPEG with the operator, the two files and their digests in the order of the function", async () => {
    const { client, query } = clientReturning({
      position: 2,
      replay: false,
      version: 7,
    });
    expect(await addEntryArt(client, PRINCIPAL, picture)).toEqual({
      position: 2,
      replay: false,
      version: 7,
    });
    const [sql, values] = query.mock.calls[0] ?? [];
    expect(FUNCTION.exec(sql ?? "")?.[1]).toBe("admin_entry_art_add");
    expect(sql).toContain("'image/jpeg'");
    expect(values).toEqual([
      PRINCIPAL,
      ID,
      "left",
      "key-large",
      1200,
      1500,
      1000,
      "large".repeat(8),
      "key-small",
      800,
      1000,
      1000,
      "small".repeat(8),
    ]);
  });

  it("says when the picture was already there, and when it was already removed", async () => {
    const { client } = clientReturning({
      position: null,
      removed: true,
      replay: true,
      version: 7,
    });
    expect(await addEntryArt(client, PRINCIPAL, picture)).toEqual({
      position: null,
      replay: true,
      version: 7,
    });
  });

  it("calls one function for each of the other operations, with the operator first", async () => {
    const { client, query } = clientReturning({
      images: [],
      pendingCleanup: [],
      version: 4,
    });
    expect(await listEntryArt(client, PRINCIPAL)).toEqual({
      images: [],
      pendingCleanup: [],
      version: 4,
    });
    expect(await reorderEntryArt(client, PRINCIPAL, [ID], 3)).toBe(4);
    expect(await removeEntryArt(client, PRINCIPAL, ID, 3)).toBe(4);
    await markEntryArtObjectDeleted(client, PRINCIPAL, ID);
    expect(
      query.mock.calls.map(([sql, values]) => [FUNCTION.exec(sql)?.[1], values])
    ).toEqual([
      ["admin_entry_art_list", [PRINCIPAL]],
      ["admin_entry_art_reorder", [PRINCIPAL, [ID], 3]],
      ["admin_entry_art_remove", [PRINCIPAL, ID, 3]],
      ["admin_entry_art_mark_object_deleted", [PRINCIPAL, ID]],
    ]);
  });

  it.each([
    "entry_art_conflict",
    "entry_art_invalid_order",
    "entry_art_limit",
    "entry_art_not_found",
    "entry_art_stale",
  ])("turns the refusal %s into its typed error", async (code) => {
    const attempt = removeEntryArt(
      clientFailing(raisedBy(code)),
      PRINCIPAL,
      ID,
      1
    );
    await expect(attempt).rejects.toBeInstanceOf(EntryArtRefusedError);
    await expect(attempt).rejects.toMatchObject({ code });
  });

  it.each([
    raisedBy("entry_art_limit", "42501"),
    raisedBy("new row violates check constraint", "23514"),
    new Error("connection lost"),
  ])("leaves any other failure as it is (%s)", async (error) => {
    await expect(
      addEntryArt(clientFailing(error), PRINCIPAL, picture)
    ).rejects.toBe(error);
  });

  it.each([
    undefined,
    null,
    "x",
    {},
    { images: [], pendingCleanup: [], version: "4" },
  ])("refuses an answer it cannot read (%j)", async (answer) => {
    await expect(
      listEntryArt(clientReturning(answer).client, PRINCIPAL)
    ).rejects.toThrow("entry_art_unreadable");
  });
});
