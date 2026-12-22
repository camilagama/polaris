/**
 * The hygiene of a picture of the entry screen (ADR 0108, item 10): the server never decodes the image and never keeps
 * the operator's file. It reads the JPEG segment by segment, refuses what is not a plain baseline one, and builds a new
 * file from the validated parts: its own APP0, the quantization and Huffman tables, one SOF0, one scan, and nothing
 * after the end. Every other segment (EXIF with its GPS, XMP, ICC, JFXX, comments) is left behind. The size, the bytes
 * and the digest are the ones of the new file. If a real picture does not fit these rules, the answer is to encode it
 * again, never to loosen the parser.
 */

/** The ceiling of one file, in the request and in the bucket (the CHECK of `platform_entry_art`). */
export const MAX_JPEG_BYTES = 1_048_576;

export type EntryArtSize = "large" | "small";
export type EntryArtImageReason =
  | "bad_dimensions"
  | "bad_ratio"
  | "malformed"
  | "not_baseline"
  | "not_jpeg"
  | "truncated";

export class EntryArtImageError extends Error {
  readonly reason: EntryArtImageReason;

  constructor(reason: EntryArtImageReason) {
    super(`entry_art_image_${reason}`);
    this.name = "EntryArtImageError";
    this.reason = reason;
  }
}

export interface SanitizedJpeg {
  bytes: Uint8Array<ArrayBuffer>;
  height: number;
  /** Hex. */
  sha256: string;
  width: number;
}

const SOF0 = 0xc0;
const DHT = 0xc4;
const RST0 = 0xd0;
const RST7 = 0xd7;
const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const DQT = 0xdb;
const DRI = 0xdd;
const APP0 = 0xe0;
const APP15 = 0xef;
const COM = 0xfe;
/** The segments that go to the new file, once validated. */
const KEPT: ReadonlySet<number> = new Set([SOF0, DHT, DQT, DRI, SOS]);

/** SOI and a JFIF 1.01 APP0 with no density unit and no thumbnail, written here and never copied from the file. */
const HEADER = Uint8Array.of(
  0xff,
  SOI,
  0xff,
  APP0,
  0x00,
  0x10,
  0x4a,
  0x46,
  0x49,
  0x46,
  0x00,
  0x01,
  0x01,
  0x00,
  0x00,
  0x01,
  0x00,
  0x01,
  0x00,
  0x00
);
const TRAILER = Uint8Array.of(0xff, EOI);
/** The samplings browsers write for the luma of three components (4:4:4, 4:2:2, 4:4:0 and 4:2:0). */
const LUMA_SAMPLINGS: ReadonlySet<number> = new Set([0x11, 0x21, 0x12, 0x22]);
const PLAIN_SAMPLING = 0x11;
/** The largest category of a coefficient in 8-bit baseline: 11 for DC, 10 for AC. */
const MAX_DC_CATEGORY = 11;
const MAX_AC_CATEGORY = 10;
const NEAR_BYTES = 8;

interface Component {
  id: number;
  quantization: number;
}

interface Frame {
  components: Component[];
  height: number;
  width: number;
}

interface Tables {
  /** Class (0 DC, 1 AC) times 16 plus the id. */
  huffman: Set<number>;
  quantization: Set<number>;
}

function refuse(reason: EntryArtImageReason): never {
  throw new EntryArtImageError(reason);
}

function byteAt(bytes: Uint8Array, index: number): number {
  return bytes[index] ?? refuse("truncated");
}

function wordAt(bytes: Uint8Array, index: number): number {
  return byteAt(bytes, index) * 256 + byteAt(bytes, index + 1);
}

function checkDimensions(
  width: number,
  height: number,
  size: EntryArtSize
): void {
  if (size === "small") {
    if (width !== 800 || height !== 1000) {
      refuse("bad_dimensions");
    }
    return;
  }
  if (width < 1200 || width > 1600 || height < 1500 || height > 2000) {
    refuse("bad_dimensions");
  }
  if (Math.abs(height * 4 - width * 5) > 5) {
    refuse("bad_ratio");
  }
}

function readFrame(segment: Uint8Array, size: EntryArtSize): Frame {
  if (segment.length < 6) {
    refuse("malformed");
  }
  if (segment[0] !== 8) {
    refuse("not_baseline");
  }
  const height = wordAt(segment, 1);
  const width = wordAt(segment, 3);
  checkDimensions(width, height, size);
  const count = byteAt(segment, 5);
  if ((count !== 1 && count !== 3) || segment.length !== 6 + count * 3) {
    refuse("malformed");
  }
  const components: Component[] = [];
  for (let index = 0; index < count; index += 1) {
    const id = byteAt(segment, 6 + index * 3);
    const sampling = byteAt(segment, 7 + index * 3);
    const quantization = byteAt(segment, 8 + index * 3);
    const common =
      count === 3 && index === 0
        ? LUMA_SAMPLINGS.has(sampling)
        : sampling === PLAIN_SAMPLING;
    if (
      !common ||
      quantization > 3 ||
      components.some((other) => other.id === id)
    ) {
      refuse("malformed");
    }
    components.push({ id, quantization });
  }
  return { components, height, width };
}

function readQuantization(segment: Uint8Array, tables: Tables): void {
  if (segment.length === 0 || segment.length % 65 !== 0) {
    refuse("malformed");
  }
  for (let start = 0; start < segment.length; start += 65) {
    // the high half is the precision, 0 (8 bits) in baseline; the low half is the id
    const id = byteAt(segment, start);
    if (
      id > 3 ||
      tables.quantization.has(id) ||
      segment.subarray(start + 1, start + 65).includes(0)
    ) {
      refuse("malformed");
    }
    tables.quantization.add(id);
  }
}

/** The number of symbols of the table, whose 16 counts must be the lengths of a possible prefix code. */
function huffmanSymbols(counts: Uint8Array): number {
  let code = 0;
  let total = 0;
  for (let length = 1; length <= 16; length += 1) {
    const count = byteAt(counts, length - 1);
    code += count;
    total += count;
    // the code of all ones is reserved, so the next free one still fits in this length
    if (code >= 2 ** length) {
      refuse("malformed");
    }
    code *= 2;
  }
  return total;
}

function isBaselineSymbol(symbol: number, table: number): boolean {
  if (table < 16) {
    return symbol <= MAX_DC_CATEGORY;
  }
  const category = symbol % 16;
  return category === 0
    ? symbol === 0x00 || symbol === 0xf0
    : category <= MAX_AC_CATEGORY;
}

function readHuffman(segment: Uint8Array, tables: Tables): void {
  let start = 0;
  do {
    const table = segment[start] ?? refuse("malformed");
    const symbolsStart = start + 17;
    if (
      (table !== 0x00 && table !== 0x01 && table !== 0x10 && table !== 0x11) ||
      tables.huffman.has(table) ||
      symbolsStart > segment.length
    ) {
      refuse("malformed");
    }
    const total = huffmanSymbols(segment.subarray(start + 1, symbolsStart));
    const symbols = segment.subarray(symbolsStart, symbolsStart + total);
    if (
      total === 0 ||
      symbols.length !== total ||
      // each symbol once, which also keeps a table within the 256 a byte can name
      new Set(symbols).size !== total ||
      !symbols.every((symbol) => isBaselineSymbol(symbol, table))
    ) {
      refuse("malformed");
    }
    tables.huffman.add(table);
    start = symbolsStart + total;
  } while (start < segment.length);
}

function checkScan(
  segment: Uint8Array,
  frame: Frame,
  { huffman, quantization }: Tables
): void {
  const count = frame.components.length;
  if (segment.length !== 4 + count * 2 || segment[0] !== count) {
    refuse("malformed");
  }
  for (const [index, component] of frame.components.entries()) {
    const selector = byteAt(segment, 2 + index * 2);
    const dc = Math.floor(selector / 16);
    const ac = selector % 16;
    if (
      segment[1 + index * 2] !== component.id ||
      !quantization.has(component.quantization) ||
      !huffman.has(dc) ||
      !huffman.has(16 + ac)
    ) {
      refuse("malformed");
    }
  }
  const spectral = 1 + count * 2;
  if (
    segment[spectral] !== 0 ||
    segment[spectral + 1] !== 63 ||
    segment[spectral + 2] !== 0
  ) {
    refuse("not_baseline");
  }
}

/**
 * The next 0xFF from here, or -1. The bytes just ahead are looked at one by one and only a long stretch goes to the
 * native search: a file made of stuffed bytes would otherwise cost one native call for every two of them.
 */
function nextMark(bytes: Uint8Array, from: number): number {
  const near = Math.min(from + NEAR_BYTES, bytes.length);
  for (let at = from; at < near; at += 1) {
    if (bytes[at] === 0xff) {
      return at;
    }
  }
  return bytes.indexOf(0xff, near);
}

/** Where the compressed data ends: at the first EOI, with only stuffed bytes and restarts in their order before it. */
function scanEnd(bytes: Uint8Array, start: number, restarts: boolean): number {
  let expected = RST0;
  let at = nextMark(bytes, start);
  while (at !== -1) {
    const marker = byteAt(bytes, at + 1);
    if (marker === EOI) {
      return at === start ? refuse("truncated") : at;
    }
    if (marker !== 0x00) {
      if (marker === SOS) {
        refuse("not_baseline");
      }
      if (!restarts || marker !== expected) {
        refuse("malformed");
      }
      expected = marker === RST7 ? RST0 : marker + 1;
    }
    at = nextMark(bytes, at + 2);
  }
  return refuse("truncated");
}

function isMetadata(marker: number): boolean {
  return (marker >= APP0 && marker <= APP15) || marker === COM;
}

/** Every other frame of the standard: extended, progressive, lossless, hierarchical and arithmetic (with its DAC). */
function isOtherFrame(marker: number): boolean {
  return marker > SOF0 && marker <= 0xcf && marker !== DHT;
}

interface Segment {
  content: Uint8Array;
  marker: number;
  /** Where the next one starts. */
  next: number;
  /** With its marker and length. */
  whole: Uint8Array;
}

function readSegment(bytes: Uint8Array, position: number): Segment {
  if (byteAt(bytes, position) !== 0xff) {
    refuse("malformed");
  }
  const marker = byteAt(bytes, position + 1);
  if (isOtherFrame(marker)) {
    refuse("not_baseline");
  }
  if (!(isMetadata(marker) || KEPT.has(marker))) {
    refuse("malformed");
  }
  const length = wordAt(bytes, position + 2);
  const next = position + 2 + length;
  if (length < 2) {
    refuse("malformed");
  }
  if (next > bytes.length) {
    refuse("truncated");
  }
  return {
    content: bytes.subarray(position + 4, next),
    marker,
    next,
    whole: bytes.subarray(position, next),
  };
}

/** What the segments before the scan said. */
interface Head {
  frame?: Frame;
  restarts?: boolean;
  tables: Tables;
}

function readHead(
  { content, marker }: Segment,
  head: Head,
  size: EntryArtSize
): void {
  if (marker === DQT) {
    readQuantization(content, head.tables);
  } else if (marker === DHT) {
    readHuffman(content, head.tables);
  } else if (marker === SOF0) {
    if (head.frame) {
      refuse("malformed");
    }
    head.frame = readFrame(content, size);
  } else {
    if (head.restarts !== undefined || content.length !== 2) {
      refuse("malformed");
    }
    head.restarts = wordAt(content, 0) > 0;
  }
}

interface Parsed {
  frame: Frame;
  /** What goes between the header and the trailer: whole validated segments, then the compressed data. */
  parts: Uint8Array[];
}

function parse(bytes: Uint8Array, size: EntryArtSize): Parsed {
  if (!(bytes[0] === 0xff && bytes[1] === SOI && bytes[2] === 0xff)) {
    refuse("not_jpeg");
  }
  const head: Head = {
    tables: { huffman: new Set(), quantization: new Set() },
  };
  const parts: Uint8Array[] = [];
  let segment = readSegment(bytes, 2);
  while (segment.marker !== SOS) {
    if (!isMetadata(segment.marker)) {
      readHead(segment, head, size);
      parts.push(segment.whole);
    }
    segment = readSegment(bytes, segment.next);
  }
  const frame = head.frame ?? refuse("malformed");
  checkScan(segment.content, frame, head.tables);
  const end = scanEnd(bytes, segment.next, head.restarts === true);
  parts.push(segment.whole, bytes.subarray(segment.next, end));
  return { frame, parts };
}

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const joined = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0)
  );
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

/** The new file without its digest: the whole of the synchronous work. */
export function rebuildJpeg(
  bytes: Uint8Array,
  size: EntryArtSize
): Omit<SanitizedJpeg, "sha256"> {
  const { frame, parts } = parse(bytes, size);
  return {
    bytes: concat([HEADER, ...parts, TRAILER]),
    height: frame.height,
    width: frame.width,
  };
}

/** The new file with its digest. Throws `EntryArtImageError`, and nothing else, for any input. */
export async function sanitizeJpeg(
  bytes: Uint8Array,
  size: EntryArtSize
): Promise<SanitizedJpeg> {
  const rebuilt = rebuildJpeg(bytes, size);
  const digest = await crypto.subtle.digest("SHA-256", rebuilt.bytes);
  const sha256 = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return { ...rebuilt, sha256 };
}
