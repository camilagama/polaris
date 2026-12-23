import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  EntryArtImageError,
  type EntryArtImageReason,
  rebuildJpeg,
  sanitizeJpeg,
} from "./entry-art-jpeg";
import {
  type JpegParts,
  largeJpeg,
  quantizedBy,
  segment,
} from "./entry-art-test-support";

/** The limits of the parser at their edges: what an encoder may write passes, what a decoder cannot open does not. */

function reasonOf(parts: JpegParts): EntryArtImageReason | null {
  try {
    rebuildJpeg(largeJpeg({ scan: [1], ...parts }), "large");
    return null;
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(EntryArtImageError);
    return (error as EntryArtImageError).reason;
  }
}

/** The counts of the AC table of Annex K, 125 codes of 16 bits, over its 162 symbols; the parser ignores their order. */
const ANNEX_K_AC_COUNTS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125];
const ANNEX_K_AC_SYMBOLS = [
  0x00,
  0xf0,
  ...Array.from({ length: 16 }, (_, run) =>
    Array.from({ length: 10 }, (_size, size) => run * 16 + size + 1)
  ).flat(),
];
const ANNEX_K_DC = [
  ...[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
  ...Array.from({ length: 12 }, (_, category) => category),
];

const eightBitTable = (id: number) =>
  segment(0xdb, [id, ...new Array(64).fill(1)]);

describe("the edges of what is accepted", () => {
  it("takes Huffman tables as long as the standard's, with codes of 16 bits and the run of 16 zeros", () => {
    const huffman = segment(0xc4, [
      0x00,
      ...ANNEX_K_DC,
      0x10,
      ...ANNEX_K_AC_COUNTS,
      ...ANNEX_K_AC_SYMBOLS,
    ]);
    expect(reasonOf({ huffman })).toBeNull();
  });

  it("takes a ratio off 4:5 by the whole tolerance", () => {
    expect(reasonOf({ height: 1500, width: 1201 })).toBeNull();
  });

  it.each<[string, JpegParts, EntryArtImageReason]>([
    ["a precision under 8 bits", { precision: 7 }, "not_baseline"],
    [
      "a quantization table declared 16-bit beside a good one",
      { quantization: [...eightBitTable(0), ...eightBitTable(0x10)] },
      "malformed",
    ],
    [
      "a quantization table with id 4 beside a good one",
      { quantization: [...eightBitTable(0), ...eightBitTable(4)] },
      "malformed",
    ],
    [
      "a scan header longer than its components",
      { spectral: [0, 63, 0, 0] },
      "malformed",
    ],
  ])("refuses %s", (_name, parts, reason) => {
    expect(reasonOf(parts)).toBe(reason);
  });

  it("writes every byte of the digest in two digits, small ones included", async () => {
    const files = [1, 2, 3, 4, 5].map((step) => largeJpeg(quantizedBy(step)));
    const expected = files.map((file) =>
      createHash("sha256").update(file).digest("hex")
    );
    // without a byte under 16 among them, a digest written short would still match
    expect(
      expected
        .join("")
        .match(/../g)
        ?.some((byte) => byte < "10")
    ).toBe(true);
    const digests = await Promise.all(
      files.map(async (file) => (await sanitizeJpeg(file, "large")).sha256)
    );
    expect(digests).toEqual(expected);
  });
});
