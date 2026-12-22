import type { MediaCleanupClient } from "@polaris/db/media-cleanup";
import { describe, expect, it, vi } from "vitest";
import type { MediaBucketBinding } from "./environment";
import {
  MEDIA_STAGING_RETENTION_MS,
  reconcileRemovedMedia,
  reconcileStagedMedia,
} from "./media-reconciler";

const now = new Date("2026-10-10T12:00:00.000Z");
const attemptId = "de305d54-75b4-431b-adb2-eb6b9e546015";
const storageKey = `media/v2/org/0199c2d0-0000-7000-8000-000000000001/de305d54-75b4-431b-adb2-eb6b9e546014/${"a".repeat(64)}/${attemptId}.webp`;
const markerKey = `media/staging/v1/2026/10/09/11/${attemptId}.json`;
const staleUpload = new Date(now.getTime() - MEDIA_STAGING_RETENTION_MS - 1000);
const marker = new TextEncoder().encode(
  JSON.stringify({ storageKey, version: 1 })
);

type ListPage = Awaited<ReturnType<MediaBucketBinding["list"]>>;

function page(input: {
  cursor?: string;
  keys?: string[];
  truncated: boolean;
}): ListPage {
  return {
    ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
    objects: (input.keys ?? []).map((key) => ({
      key,
      uploaded: staleUpload,
    })),
    truncated: input.truncated,
  } as unknown as ListPage;
}

function fixture(pages: ListPage[], options: { referenced?: boolean } = {}) {
  const queue = [...pages];
  const list = vi.fn(() =>
    Promise.resolve(queue.shift() ?? page({ truncated: false }))
  );
  const mediaBucket: MediaBucketBinding = {
    delete: vi.fn(() => Promise.resolve()),
    get: vi.fn(() =>
      Promise.resolve({
        arrayBuffer: () =>
          Promise.resolve(marker.slice().buffer as ArrayBuffer),
        body: new Response(marker.slice().buffer as ArrayBuffer)
          .body as ReadableStream<Uint8Array>,
        httpEtag: '"test"',
        size: marker.byteLength,
        uploaded: now,
      })
    ),
    head: vi.fn(() => Promise.resolve(null)),
    list,
    put: vi.fn(() => Promise.resolve({ etag: '"test"' })),
  };
  const cleanupClient: MediaCleanupClient = {
    claimOrphan: vi.fn(() => Promise.resolve(options.referenced !== true)),
    close: vi.fn(() => Promise.resolve()),
    finalizeUnlinked: vi.fn(() => Promise.resolve(true)),
    listUnlinked: vi.fn(() => Promise.resolve([])),
  };
  return { cleanupClient, mediaBucket };
}

describe("reconcileStagedMedia paging and report", () => {
  it("lists 500 staging markers per page and hands each page's cursor to the next call", async () => {
    const f = fixture([
      page({ cursor: "c1", truncated: true }),
      page({ truncated: false }),
    ]);

    await reconcileStagedMedia({ ...f, now });

    expect(f.mediaBucket.list).toHaveBeenCalledTimes(2);
    expect(f.mediaBucket.list).toHaveBeenNthCalledWith(1, {
      limit: 500,
      prefix: "media/staging/v1/",
    });
    expect(vi.mocked(f.mediaBucket.list).mock.calls[0]?.[0]).not.toHaveProperty(
      "cursor"
    );
    expect(f.mediaBucket.list).toHaveBeenNthCalledWith(2, {
      cursor: "c1",
      limit: 500,
      prefix: "media/staging/v1/",
    });
  });

  it("fails when a truncated page brings no cursor", async () => {
    const f = fixture([page({ truncated: true })]);

    await expect(reconcileStagedMedia({ ...f, now })).rejects.toThrow(
      "media_staging_cursor_invalid"
    );
    expect(f.mediaBucket.list).toHaveBeenCalledTimes(1);
  });

  it("fails when the bucket repeats a cursor instead of looping on it", async () => {
    const f = fixture([
      page({ cursor: "c1", truncated: true }),
      page({ cursor: "c1", truncated: true }),
    ]);

    await expect(reconcileStagedMedia({ ...f, now })).rejects.toThrow(
      "media_staging_cursor_invalid"
    );
    expect(f.mediaBucket.list).toHaveBeenCalledTimes(2);
  });

  it("counts the stale marker of a referenced object as deleted, without counting an orphan", async () => {
    const f = fixture([page({ keys: [markerKey], truncated: false })], {
      referenced: true,
    });

    const report = await reconcileStagedMedia({ ...f, now });

    expect(report).toEqual({
      failed: 0,
      markersDeleted: 1,
      orphanObjectsDeleted: 0,
      referencedObjectsKept: 1,
      scanned: 1,
      skippedRecent: 0,
    });
    expect(f.mediaBucket.delete).toHaveBeenCalledWith(markerKey);
    expect(f.mediaBucket.delete).not.toHaveBeenCalledWith(storageKey);
  });

  it("does not treat an object under the staging prefix that is not a .json marker as one", async () => {
    const notMarker = `media/staging/v1/2026/10/09/11/${attemptId}.txt`;
    const f = fixture([page({ keys: [notMarker], truncated: false })]);

    await expect(reconcileStagedMedia({ ...f, now })).rejects.toThrow(
      "media_staging_reconciliation_incomplete"
    );
    expect(f.cleanupClient.claimOrphan).not.toHaveBeenCalled();
    expect(f.mediaBucket.delete).not.toHaveBeenCalled();
  });
});

describe("reconcileRemovedMedia incomplete run", () => {
  it("logs the report of an incomplete run for the operator before failing", async () => {
    const assetId = "0199c2d0-0000-7000-8000-0000000000aa";
    const f = fixture([]);
    const queue = [[{ assetId, storageKey }]];
    f.cleanupClient.listUnlinked = vi.fn(() =>
      Promise.resolve(queue.shift() ?? [])
    );
    f.cleanupClient.finalizeUnlinked = vi.fn(() => Promise.resolve(false));
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await expect(reconcileRemovedMedia(f)).rejects.toThrow(
      "media_removed_reconciliation_incomplete"
    );

    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({
        deleted: 0,
        event: "media_removed_reconciliation_incomplete",
        failed: 1,
        scanned: 1,
      })
    );
    logged.mockRestore();
  });
});
