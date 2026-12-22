import { describe, expect, it } from "vitest";
import {
  EntryArtImageError,
  type EntryArtImageReason,
  type EntryArtSize,
  MAX_JPEG_BYTES,
  rebuildJpeg,
  sanitizeJpeg,
} from "./entry-art-jpeg";
import {
  type JpegParts,
  jpeg,
  largeJpeg,
  segment,
  smallJpeg,
  text,
  word,
} from "./entry-art-test-support";

/** The hygiene of the entry screen's pictures (ADR 0108, item 10): what leaves the server was built by the server. */

const latin1 = new TextDecoder("latin1");
const GPS = [
  ...text("Exif"),
  0,
  0,
  ...text("II*"),
  0,
  ...text("GPSLatitude -23.5505 GPSLongitude -46.6333"),
];
const EXIF = segment(0xe1, GPS);
const XMP = segment(0xe1, text("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>"));
const ICC = segment(0xe2, text("ICC_PROFILE\0sRGB"));
const PHOTOSHOP = segment(0xed, text("Photoshop 3.0\0Adobe"));
const JFXX = segment(0xe0, [
  ...text("JFXX"),
  0,
  0x10,
  ...smallJpeg({ scan: [1] }),
]);
const COMMENT = segment(0xfe, text("feito por Fulano"));

function reasonOf(
  bytes: Uint8Array,
  size: EntryArtSize = "large"
): EntryArtImageReason | null {
  try {
    rebuildJpeg(bytes, size);
    return null;
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(EntryArtImageError);
    return (error as EntryArtImageError).reason;
  }
}

const dqt = (content: readonly number[]) => ({
  quantization: segment(0xdb, content),
});
const counts = (...first: number[]) => [
  ...first,
  ...new Array(16 - first.length).fill(0),
];
/** The table under test and the good one of the other class, so that only the first can be refused. */
const dht = (content: readonly number[]) => ({
  huffman: [
    ...segment(0xc4, [content[0] === 0x10 ? 0 : 0x10, ...counts(1), 0]),
    ...segment(0xc4, content),
  ],
});

describe("a picture the operator's browser prepared", () => {
  it("keeps a plain file as it is, with the size and the digest of the new file", async () => {
    const input = largeJpeg();
    const output = await sanitizeJpeg(input, "large");
    expect(output.bytes).toEqual(input);
    expect(output).toMatchObject({ height: 1500, width: 1200 });
    const digest = await crypto.subtle.digest("SHA-256", output.bytes);
    expect(output.sha256).toBe(Buffer.from(digest).toString("hex"));
  });

  it.each<[string, JpegParts]>([
    ["one component", { components: 1 }],
    ["Huffman tables in segments of their own", dht([0, ...counts(1), 0])],
    ["4:4:4", { sampling: 0x11 }],
    ["4:2:2", { sampling: 0x21 }],
    ["4:4:0", { sampling: 0x12 }],
    ["the largest size", { height: 2000, width: 1600 }],
    ["a ratio off by the rounding", { height: 1501, width: 1200 }],
    [
      "an interval of restarts equal to zero",
      { restart: segment(0xdd, [0, 0]) },
    ],
    [
      "the restarts in their order, back to the first after the eighth",
      {
        restart: segment(0xdd, [0, 1]),
        scan: [0, 1, 2, 3, 4, 5, 6, 7, 0]
          .flatMap((n) => [1, 0xff, 0xd0 + n])
          .concat(1),
      },
    ],
    [
      "stuffed bytes, near and far",
      { scan: [1, 0xff, 0, ...new Array(40).fill(2), 0xff, 0] },
    ],
  ])("accepts %s", (_name, parts) => {
    expect(reasonOf(largeJpeg(parts))).toBeNull();
  });

  it("drops EXIF with its GPS, XMP, ICC, Photoshop, JFXX and comments, and changes the digest of nothing else", async () => {
    const metadata = [EXIF, XMP, ICC, JFXX, PHOTOSHOP, COMMENT].flat();
    const dirty = largeJpeg({ metadata });
    expect(latin1.decode(dirty)).toContain("GPSLatitude");
    const clean = await sanitizeJpeg(dirty, "large");
    const content = latin1.decode(clean.bytes);
    for (const trace of [
      "Exif",
      "GPS",
      "http://ns.adobe.com",
      "JFXX",
      "ICC_PROFILE",
      "Adobe",
      "Fulano",
    ]) {
      expect(content).not.toContain(trace);
    }
    expect(clean.bytes).toEqual(largeJpeg());
  });

  it("drops the metadata between the other segments and an APP0 as long as a segment can be", () => {
    const giant = segment(0xe0, new Array(65_533).fill(0x41));
    const { bytes } = rebuildJpeg(
      largeJpeg({ metadata: giant, restart: [...EXIF, ...COMMENT] }),
      "large"
    );
    expect(bytes).toEqual(largeJpeg());
  });

  it("cuts everything after the first end of image", () => {
    const polyglot = largeJpeg({
      trailing: [...text("<script>alert(1)</script>PK"), 0xff, 0xd9],
    });
    expect(rebuildJpeg(polyglot, "large").bytes).toEqual(largeJpeg());
  });

  it("is stable: its own output passes unchanged", () => {
    const { bytes } = rebuildJpeg(smallJpeg({ metadata: EXIF }), "small");
    expect(rebuildJpeg(bytes, "small").bytes).toEqual(bytes);
  });
});

describe("what is refused", () => {
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0]);

  it.each<[string, Uint8Array, EntryArtImageReason]>([
    ["an empty file", new Uint8Array(), "not_jpeg"],
    ["a renamed PNG", PNG, "not_jpeg"],
    ["a WebP", Uint8Array.from(text("RIFF\0\0\0\0WEBPVP8 ")), "not_jpeg"],
    ["12 bits in SOF0", largeJpeg({ precision: 12 }), "not_baseline"],
    [
      "12 bits in SOF1",
      largeJpeg({ frameMarker: 0xc1, precision: 12 }),
      "not_baseline",
    ],
    ["a progressive file", largeJpeg({ frameMarker: 0xc2 }), "not_baseline"],
    ["a lossless file", largeJpeg({ frameMarker: 0xc3 }), "not_baseline"],
    ["an arithmetic file", largeJpeg({ frameMarker: 0xc9 }), "not_baseline"],
    [
      "arithmetic conditioning",
      largeJpeg({ restart: segment(0xcc, [0, 0]) }),
      "not_baseline",
    ],
    [
      "a scan of part of the spectrum",
      largeJpeg({ spectral: [0, 5, 0] }),
      "not_baseline",
    ],
    [
      "a scan that starts past the first",
      largeJpeg({ spectral: [1, 63, 0] }),
      "not_baseline",
    ],
    [
      "a scan of successive approximation",
      largeJpeg({ spectral: [0, 63, 1] }),
      "not_baseline",
    ],
    [
      "a second scan",
      largeJpeg({ scan: [1, ...segment(0xda, [1, 1, 0, 0, 63, 0]), 1] }),
      "not_baseline",
    ],
    [
      "another table in the middle of the data",
      largeJpeg({ scan: [1, ...segment(0xdb, [0]), 1] }),
      "malformed",
    ],
    [
      "a restart nobody declared",
      largeJpeg({ scan: [1, 0xff, 0xd0, 1] }),
      "malformed",
    ],
    [
      "a restart under an interval of zero",
      largeJpeg({ restart: segment(0xdd, [0, 0]), scan: [1, 0xff, 0xd0, 1] }),
      "malformed",
    ],
    [
      "a restart out of order",
      largeJpeg({ restart: segment(0xdd, [0, 1]), scan: [1, 0xff, 0xd1, 1] }),
      "malformed",
    ],
    ["no data at all", largeJpeg({ scan: [] }), "truncated"],
    [
      "two frames",
      largeJpeg({
        restart: segment(0xc0, [
          8,
          ...word(1500),
          ...word(1200),
          1,
          1,
          0x11,
          0,
        ]),
      }),
      "malformed",
    ],
    ["no frame", largeJpeg({ frame: [] }), "malformed"],
    [
      "a frame with no room for its size",
      largeJpeg({ frame: segment(0xc0, [8, 0, 0]) }),
      "malformed",
    ],
    [
      "a frame longer than its components",
      largeJpeg({
        frame: segment(0xc0, [
          8,
          ...word(1500),
          ...word(1200),
          1,
          1,
          0x11,
          0,
          0,
        ]),
      }),
      "malformed",
    ],
    ["four components (CMYK)", largeJpeg({ components: 4 }), "malformed"],
    ["two components", largeJpeg({ components: 2 }), "malformed"],
    ["an uncommon sampling", largeJpeg({ sampling: 0x41 }), "malformed"],
    [
      "two components with one id",
      largeJpeg({
        frame: segment(0xc0, [
          8,
          ...word(1500),
          ...word(1200),
          3,
          1,
          0x22,
          0,
          1,
          0x11,
          0,
          3,
          0x11,
          0,
        ]),
      }),
      "malformed",
    ],
    [
      "a chroma sampled like the luma",
      largeJpeg({
        frame: segment(0xc0, [
          8,
          ...word(1500),
          ...word(1200),
          3,
          1,
          0x22,
          0,
          2,
          0x22,
          0,
          3,
          0x11,
          0,
        ]),
      }),
      "malformed",
    ],
    [
      "a quantization table that does not exist",
      largeJpeg({
        frame: segment(0xc0, [
          8,
          ...word(1500),
          ...word(1200),
          3,
          1,
          0x22,
          2,
          2,
          0x11,
          0,
          3,
          0x11,
          0,
        ]),
      }),
      "malformed",
    ],
    [
      "a table of 16 bits",
      largeJpeg(dqt([0x10, ...new Array(64).fill(1)])),
      "malformed",
    ],
    [
      "a quantization step of zero",
      largeJpeg(dqt([0, ...new Array(63).fill(1), 0])),
      "malformed",
    ],
    [
      "the same quantization table twice",
      largeJpeg(
        dqt([0, ...new Array(64).fill(1), 0, ...new Array(64).fill(1)])
      ),
      "malformed",
    ],
    [
      "a quantization segment cut short",
      largeJpeg(dqt([0, 1, 1])),
      "malformed",
    ],
    ["an empty quantization segment", largeJpeg(dqt([])), "malformed"],
    [
      "Huffman lengths no code can have",
      largeJpeg(dht([0, ...counts(3), 0, 1, 2])),
      "malformed",
    ],
    [
      "a Huffman code of all ones",
      largeJpeg(dht([0, ...counts(2), 0, 1])),
      "malformed",
    ],
    [
      "more Huffman symbols than the segment",
      largeJpeg(dht([0, ...counts(0, 0, 0, 9), 0, 1])),
      "malformed",
    ],
    [
      "a Huffman table with no symbol",
      largeJpeg(dht([0, ...counts(0)])),
      "malformed",
    ],
    [
      "a Huffman segment cut in its counts",
      largeJpeg(dht([0, 1, 0])),
      "malformed",
    ],
    [
      "an empty Huffman segment",
      largeJpeg({
        huffman: [...dht([0, ...counts(1), 0]).huffman, ...segment(0xc4, [])],
      }),
      "malformed",
    ],
    [
      "a third Huffman table",
      largeJpeg(dht([0, ...counts(1), 0, 0x02, ...counts(1), 0])),
      "malformed",
    ],
    [
      "the same Huffman table twice",
      largeJpeg(dht([0, ...counts(1), 0, 0, ...counts(1), 0])),
      "malformed",
    ],
    [
      "more symbols than a byte can name, under lengths a code can have",
      largeJpeg(
        dht([
          0x10,
          ...counts(0, 0, 0, 0, 0, 0, 0, 0, 255, 255),
          ...new Array(510).fill(0x01),
        ])
      ),
      "malformed",
    ],
    [
      "a Huffman symbol twice",
      largeJpeg(dht([0, ...counts(0, 2), 1, 1])),
      "malformed",
    ],
    [
      "a DC category past 8 bits",
      largeJpeg(dht([0, ...counts(1), 12])),
      "malformed",
    ],
    [
      "an AC category past 8 bits",
      largeJpeg(dht([0x10, ...counts(1), 0x0b])),
      "malformed",
    ],
    [
      "an AC run with no coefficient",
      largeJpeg(dht([0x10, ...counts(1), 0x30])),
      "malformed",
    ],
    ["no Huffman table", largeJpeg({ huffman: [] }), "malformed"],
    [
      "a DC table and no AC",
      largeJpeg({ huffman: segment(0xc4, [0, ...counts(1), 0]) }),
      "malformed",
    ],
    [
      "two restart intervals",
      largeJpeg({
        restart: [...segment(0xdd, [0, 1]), ...segment(0xdd, [0, 1])],
      }),
      "malformed",
    ],
    [
      "a restart interval of one byte",
      largeJpeg({ restart: segment(0xdd, [1]) }),
      "malformed",
    ],
    [
      "an end before any scan",
      largeJpeg({ metadata: [0xff, 0xd9] }),
      "malformed",
    ],
    [
      "a segment outside the list",
      largeJpeg({ metadata: segment(0xf0, [1]) }),
      "malformed",
    ],
    [
      "bytes between two segments",
      largeJpeg({ metadata: [...COMMENT, 1, 2] }),
      "malformed",
    ],
    [
      "a length smaller than itself",
      largeJpeg({ metadata: [0xff, 0xe1, 0, 1] }),
      "malformed",
    ],
    [
      "a length past the end of the file",
      Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1]),
      "truncated",
    ],
  ])("refuses %s", (_name, bytes, reason) => {
    expect(reasonOf(bytes)).toBe(reason);
  });

  it("refuses a scan that names another component or count", () => {
    const file = largeJpeg({ scan: [1] });
    const scan = latin1.decode(file).lastIndexOf("\u00ff\u00da");
    const other = file.slice();
    other[scan + 5] = 9;
    expect(reasonOf(other)).toBe("malformed");
    const fewer = file.slice();
    fewer[scan + 4] = 1;
    expect(reasonOf(fewer)).toBe("malformed");
  });

  it("refuses the file cut at any byte before its end", () => {
    const file = largeJpeg({ metadata: EXIF, scan: [1, 0xff, 0, 2] });
    for (let length = 0; length < file.length; length += 1) {
      expect({ length, reason: reasonOf(file.slice(0, length)) }).toEqual({
        length,
        reason: length < 3 ? "not_jpeg" : "truncated",
      });
    }
  });

  it.each<[EntryArtSize, number, number, EntryArtImageReason | null]>([
    ["large", 1200, 1500, null],
    ["large", 1600, 2000, null],
    ["large", 1199, 1500, "bad_dimensions"],
    ["large", 1601, 2000, "bad_dimensions"],
    ["large", 1200, 1499, "bad_dimensions"],
    ["large", 1600, 2001, "bad_dimensions"],
    ["large", 1200, 1502, "bad_ratio"],
    ["large", 1600, 1500, "bad_ratio"],
    ["large", 65_535, 65_535, "bad_dimensions"],
    ["large", 0, 0, "bad_dimensions"],
    ["large", 800, 1000, "bad_dimensions"],
    ["small", 800, 1000, null],
    ["small", 801, 1000, "bad_dimensions"],
    ["small", 800, 1001, "bad_dimensions"],
    ["small", 1200, 1500, "bad_dimensions"],
  ])("judges a %s file of %i x %i", (size, width, height, reason) => {
    expect(reasonOf(jpeg({ height, scan: [1], width }), size)).toBe(reason);
  });
});

describe("any bytes at all", () => {
  /** A repeatable sequence: a failure names its seed. */
  function random(seed: number) {
    let state = seed;
    return (below: number) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) % 2 ** 31;
      return Math.floor((Math.abs(state) / 2 ** 31) * below);
    };
  }

  it("either gives a file that passes again unchanged or throws the typed error", () => {
    const base = largeJpeg({
      metadata: [...EXIF, ...COMMENT],
      restart: segment(0xdd, [0, 1]),
      scan: [1, 0xff, 0, 2, 0xff, 0xd0, 3],
    });
    let accepted = 0;
    let refused = 0;
    for (let seed = 1; seed <= 4000; seed += 1) {
      const next = random(seed);
      const bytes =
        seed % 4 === 0
          ? Uint8Array.from({ length: next(200) }, () => next(256))
          : base.slice(0, seed % 4 === 1 ? next(base.length) : base.length);
      for (let change = next(4); change > 0 && bytes.length > 0; change -= 1) {
        bytes[next(bytes.length)] = next(3) === 0 ? 0xff : next(256);
      }
      try {
        const { bytes: output } = rebuildJpeg(bytes, "large");
        accepted += 1;
        expect(rebuildJpeg(output, "large").bytes).toEqual(output);
        expect(latin1.decode(output)).not.toContain("GPS");
      } catch (error: unknown) {
        refused += 1;
        expect({ error, seed }).toEqual({
          error: expect.any(EntryArtImageError),
          seed,
        });
      }
    }
    expect(accepted).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(1000);
  });

  it("carries a file of the ceiling through whole", () => {
    const shell = largeJpeg({ scan: [1] });
    const scan = new Array(MAX_JPEG_BYTES - shell.length + 1).fill(7);
    const { bytes } = rebuildJpeg(largeJpeg({ scan }), "large");
    expect(bytes.length).toBe(MAX_JPEG_BYTES);
  });
});
