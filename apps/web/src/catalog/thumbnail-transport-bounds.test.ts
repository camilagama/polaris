import { describe, expect, it } from "vitest";
import {
  createThumbnailTransport,
  parseThumbnailBatch,
  thumbnailBatchUrl,
} from "./thumbnail-transport";

const A = "0199c2d0-0000-7000-8000-00000000000a";
const B = "0199c2d0-0000-7000-8000-00000000000b";
const ORIGIN = "https://polaris.test";
/** The largest a thumbnail may be to be kept (512 KiB). */
const LARGEST = 512 * 1024;

const encoder = new TextEncoder();
/** A WebP container (RIFF, its own length, WEBP) of exactly `size` bytes; the bytes after the 12 of the header are `fill`. */
const webpOf = (size: number, fill = "x") => {
  const bytes = new Uint8Array(size);
  bytes.set(encoder.encode("RIFF"), 0);
  new DataView(bytes.buffer).setUint32(4, size - 8, true);
  bytes.set(encoder.encode("WEBP"), 8);
  bytes.fill(fill.charCodeAt(0), 12);
  return bytes;
};

describe("where the batch of thumbnails is asked", () => {
  it("uses the origin it was given", () => {
    expect(thumbnailBatchUrl("org-1", [A], ORIGIN).origin).toBe(ORIGIN);
  });

  it("falls back to the origin of the page, or to the local one when there is no page", () => {
    expect(thumbnailBatchUrl("org-1", [A]).origin).toBe(
      globalThis.location?.origin ?? "http://localhost"
    );
  });
});

describe("the size of a thumbnail that is kept", () => {
  it("keeps one that is only the 12 bytes of the header and one of exactly the largest size", () => {
    const empty = webpOf(12);
    const largest = webpOf(LARGEST);
    const body = new Uint8Array(empty.length + largest.length);
    body.set(empty, 0);
    body.set(largest, empty.length);

    const items = parseThumbnailBatch(
      [A, B],
      `${A}:${empty.length},${B}:${largest.length}`,
      body.buffer
    );

    expect(items?.get(A)?.size).toBe(12);
    expect(items?.get(B)?.size).toBe(LARGEST);
  });

  it("leaves without a thumbnail one that is a byte smaller than the header and one a byte over the largest", () => {
    const short = webpOf(12).slice(0, 11);
    const over = webpOf(LARGEST + 1);
    const body = new Uint8Array(short.length + over.length);
    body.set(short, 0);
    body.set(over, short.length);

    const items = parseThumbnailBatch(
      [A, B],
      `${A}:${short.length},${B}:${over.length}`,
      body.buffer
    );

    expect([items?.get(A), items?.get(B)]).toEqual([null, null]);
  });
});

/** A header-valid WebP of `size` bytes whose RIFF length field says `declared` instead of `size - 8`. */
const webpDeclaring = (size: number, declared: number) => {
  const bytes = webpOf(size);
  new DataView(bytes.buffer).setUint32(4, declared, true);
  return bytes;
};

const asOnlySlice = (slice: Uint8Array<ArrayBuffer>) =>
  parseThumbnailBatch([A], `${A}:${slice.length}`, slice.buffer)?.get(A);

describe("the length a thumbnail declares in its RIFF header", () => {
  it.each([
    ["the exact slice", 0, true],
    ["one byte less than the slice", -1, false],
    ["one byte more than the slice", 1, false],
  ])("is %s", (_label, delta, kept) => {
    const size = 20;
    const slice = webpDeclaring(size, size - 8 + delta);

    const item = asOnlySlice(slice);

    expect(item?.size ?? null).toBe(kept ? size : null);
  });

  it("leaves only the slice with the wrong length without a thumbnail when its neighbours are fine", () => {
    const before = webpOf(16, "a");
    const wrong = webpDeclaring(18, 18 - 8 + 1);
    const after = webpOf(14, "c");
    const body = new Uint8Array(before.length + wrong.length + after.length);
    body.set(before, 0);
    body.set(wrong, before.length);
    body.set(after, before.length + wrong.length);

    const items = parseThumbnailBatch(
      [A, B, "0199c2d0-0000-7000-8000-00000000000c"],
      `${A}:16,${B}:18,0199c2d0-0000-7000-8000-00000000000c:14`,
      body.buffer
    );

    expect(
      [...(items?.values() ?? [])].map((blob) => blob?.size ?? null)
    ).toEqual([16, null, 14]);
  });

  it("accepts the smallest container, 12 bytes declaring 4, and refuses 11 bytes declaring 3", () => {
    expect(asOnlySlice(webpDeclaring(12, 4))?.size).toBe(12);
    expect(asOnlySlice(webpDeclaring(12, 4).slice(0, 11))).toBeNull();
    expect(
      asOnlySlice(
        new Uint8Array([
          ...encoder.encode("RIFF"),
          3,
          0,
          0,
          0,
          ...encoder.encode("WEB"),
        ])
      )
    ).toBeNull();
  });
});

describe("a header written with spaces around its parts", () => {
  it("still matches each id and each size to its slice", () => {
    const first = webpOf(15, "a");
    const header = `${A} : ${first.length}, ${B} : missing`;

    const items = parseThumbnailBatch([A, B], header, first.buffer);

    expect(items?.get(A)?.size).toBe(15);
    expect(items?.get(B)).toBeNull();
  });
});

describe("an answer that is not a success, when one of the ids asked was not an id", () => {
  it.each([
    [503, "failed"],
    [403, "refused"],
  ])("stays the same answer for a %i", async (status, kind) => {
    const transport = createThumbnailTransport(
      () => Promise.resolve(new Response(null, { status })),
      ORIGIN
    );

    const answer = await transport({
      ids: [A, "not-an-id"],
      organizationId: "org-1",
      signal: new AbortController().signal,
    });

    expect(answer).toEqual({ kind });
  });
});
