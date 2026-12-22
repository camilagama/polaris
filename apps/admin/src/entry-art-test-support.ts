import type { PlatformAssetsBucket } from "./entry-art-manifest";

/**
 * What the tests of the entry-art routes share: a JPEG writer that makes real, decodable files (every block zero) out
 * of parts a test can change, and a bucket in memory with R2's conditional write. No production file imports this.
 */

export function segment(marker: number, content: readonly number[]): number[] {
  const length = content.length + 2;
  return [0xff, marker, Math.floor(length / 256), length % 256, ...content];
}

export const text = (value: string): number[] => [
  ...new TextEncoder().encode(value),
];

export const word = (value: number): number[] => [
  Math.floor(value / 256),
  value % 256,
];

/** One code of 2 bits for category 0 (DC); codes of 2 and 4 bits for "1 bit after no zeros" and the end of block (AC). */
const DC_TABLE = [0, 1, ...new Array(14).fill(0), 0];
const AC_TABLE = [0, 1, 0, 1, ...new Array(12).fill(0), 0x01, 0x00];

export interface JpegParts {
  /** After the segments of the file and before its end. */
  scan?: readonly number[];
  components?: number;
  frame?: readonly number[];
  frameMarker?: number;
  height?: number;
  huffman?: readonly number[];
  /** Right after SOI: APPn and comments. */
  metadata?: readonly number[];
  precision?: number;
  quantization?: readonly number[];
  restart?: readonly number[];
  sampling?: number;
  spectral?: readonly number[];
  /** After the end of the image. */
  trailing?: readonly number[];
  width?: number;
}

const JFIF = segment(0xe0, [...text("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);

export function jpeg({
  components = 3,
  frame,
  frameMarker = 0xc0,
  height = 1500,
  huffman = segment(0xc4, [0x00, ...DC_TABLE, 0x10, ...AC_TABLE]),
  metadata = JFIF,
  precision = 8,
  quantization = segment(0xdb, [0, ...new Array(64).fill(1)]),
  restart = [],
  sampling = 0x22,
  scan,
  spectral = [0, 63, 0],
  trailing = [],
  width = 1200,
}: JpegParts = {}): Uint8Array<ArrayBuffer> {
  const ids = Array.from({ length: components }, (_, index) => index + 1);
  const samplingOf = (id: number) =>
    components === 3 && id === 1 ? sampling : 0x11;
  const across = Math.ceil(
    width / (8 * (components === 3 ? Math.floor(sampling / 16) : 1))
  );
  const down = Math.ceil(height / (8 * (components === 3 ? sampling % 16 : 1)));
  const blocks =
    components === 3 ? Math.floor(sampling / 16) * (sampling % 16) + 2 : 1;
  // each block is 00 (no difference) and 0100 (end of block): 000100 repeated, 3 bytes for every 4 blocks
  const bytes = Math.ceil((across * down * blocks) / 4) * 3;
  const pattern = [0b0001_0000, 0b0100_0001, 0b0000_0100] as const;
  const data =
    scan ??
    Array.from({ length: bytes }, (_, index) => pattern[index % 3] ?? 0);
  return Uint8Array.from([
    0xff,
    0xd8,
    ...metadata,
    ...quantization,
    ...(frame ??
      segment(frameMarker, [
        precision,
        ...word(height),
        ...word(width),
        components,
        ...ids.flatMap((id) => [id, samplingOf(id), 0]),
      ])),
    ...huffman,
    ...restart,
    ...segment(0xda, [
      components,
      ...ids.flatMap((id) => [id, 0x00]),
      ...spectral,
    ]),
    ...data,
    0xff,
    0xd9,
    ...trailing,
  ]);
}

export const largeJpeg = (parts: JpegParts = {}) => jpeg(parts);
export const smallJpeg = (parts: JpegParts = {}) =>
  jpeg({ height: 1000, width: 800, ...parts });

/** A picture the browser prepared under this quantization step: another step is another file, with another digest. */
export const quantizedBy = (step: number): JpegParts => ({
  quantization: segment(0xdb, [0, ...new Array(64).fill(step)]),
});

interface StoredObject {
  customMetadata?: Record<string, string>;
  etag: string;
  uploaded: Date;
  value: string | Uint8Array<ArrayBuffer>;
}

export class MemoryBucket implements PlatformAssetsBucket {
  readonly deleted: string[] = [];
  readonly objects = new Map<string, StoredObject>();
  readonly #now: () => number;
  #writes = 0;

  constructor(now: () => number) {
    this.#now = now;
  }

  delete = (keys: string[]) => {
    for (const key of keys) {
      this.deleted.push(key);
      this.objects.delete(key);
    }
    return Promise.resolve();
  };

  get = (key: string) => {
    const object = this.objects.get(key);
    const body = object && new Response(object.value).body;
    return Promise.resolve(body ? { body } : null);
  };

  head = (key: string) => {
    const object = this.objects.get(key);
    return Promise.resolve(object ? { ...object } : null);
  };

  list = ({ limit, prefix }: { limit: number; prefix: string }) =>
    Promise.resolve({
      objects: [...this.objects]
        .filter(([key]) => key.startsWith(prefix))
        .slice(0, limit)
        .map(([key, { uploaded }]) => ({ key, uploaded })),
    });

  put = (
    key: string,
    value: string | Uint8Array<ArrayBuffer>,
    options: Parameters<PlatformAssetsBucket["put"]>[2]
  ): Promise<StoredObject | null> => {
    const current = this.objects.get(key);
    const { customMetadata, onlyIf } = options;
    if (
      onlyIf &&
      ("etagMatches" in onlyIf
        ? current?.etag !== onlyIf.etagMatches
        : current !== undefined)
    ) {
      return Promise.resolve(null);
    }
    this.#writes += 1;
    const object: StoredObject = {
      ...(customMetadata ? { customMetadata } : {}),
      etag: `etag-${this.#writes}`,
      uploaded: new Date(this.#now()),
      value,
    };
    this.objects.set(key, object);
    return Promise.resolve(object);
  };
}
