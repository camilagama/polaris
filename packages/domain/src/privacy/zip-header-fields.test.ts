import { describe, expect, it } from "vitest";
import { crc32, ZipBuilder } from "./zip";

const NAME = "ação.txt";
const DATA = new TextEncoder().encode("hi");
const NAME_BYTES = new TextEncoder().encode(NAME);

const DOS_YEAR_ORIGIN = 1980;
const DOS_YEAR_STEP = 512;
const DOS_MONTH_STEP = 32;

function dosDate(value: number) {
  return {
    day: value % DOS_MONTH_STEP,
    month: Math.floor(value / DOS_MONTH_STEP) % 16,
    year: DOS_YEAR_ORIGIN + Math.floor(value / DOS_YEAR_STEP),
  };
}

function archive() {
  const zip = new ZipBuilder();
  zip.add(NAME, DATA);
  const bytes = zip.finish();
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function fields(
  view: DataView,
  start: number,
  layout: readonly (readonly [offset: number, width: 2 | 4])[]
) {
  return layout.map(([offset, width]) =>
    width === 2
      ? view.getUint16(start + offset, true)
      : view.getUint32(start + offset, true)
  );
}

const LOCAL_START = 0;
const CENTRAL_START = 30 + NAME_BYTES.length + DATA.length;
const END_START = CENTRAL_START + 46 + NAME_BYTES.length;

describe("the fixed fields of the zip headers", () => {
  it("dates every entry 1980-01-01 00:00, the earliest instant a zip can hold", () => {
    const view = archive();
    for (const [start, timeAt, dateAt] of [
      [LOCAL_START, 10, 12],
      [CENTRAL_START, 12, 14],
    ] as const) {
      expect(view.getUint16(start + timeAt, true)).toBe(0);
      expect(dosDate(view.getUint16(start + dateAt, true))).toEqual({
        day: 1,
        month: 1,
        year: 1980,
      });
    }
  });

  it("flags the name as UTF-8 in both headers, so tools do not read an accented name as a legacy code page", () => {
    const view = archive();
    expect(view.getUint16(LOCAL_START + 6, true)).toBe(0x08_00);
    expect(view.getUint16(CENTRAL_START + 8, true)).toBe(0x08_00);
  });

  it("writes the local header as version 2.0, stored, with the real checksum and sizes and no extra field", () => {
    const view = archive();
    expect(
      fields(view, LOCAL_START, [
        [0, 4],
        [4, 2],
        [8, 2],
        [14, 4],
        [18, 4],
        [22, 4],
        [26, 2],
        [28, 2],
      ])
    ).toEqual([
      0x04_03_4b_50,
      20,
      0,
      crc32(DATA),
      DATA.length,
      DATA.length,
      NAME_BYTES.length,
      0,
    ]);
  });

  it("writes the central header with no comment, no disk, plain attributes (not read-only) and the entry offset", () => {
    const view = archive();
    expect(
      fields(view, CENTRAL_START, [
        [0, 4],
        [4, 2],
        [6, 2],
        [10, 2],
        [16, 4],
        [20, 4],
        [24, 4],
        [28, 2],
        [30, 2],
        [32, 2],
        [34, 2],
        [36, 2],
        [38, 4],
        [42, 4],
      ])
    ).toEqual([
      0x02_01_4b_50,
      20,
      20,
      0,
      crc32(DATA),
      DATA.length,
      DATA.length,
      NAME_BYTES.length,
      0,
      0,
      0,
      0,
      0,
      0,
    ]);
  });

  it("points each central entry at its own local header and counts both entries in the closing record", () => {
    const second = new TextEncoder().encode("b.txt");
    const secondData = new TextEncoder().encode("xyz");
    const zip = new ZipBuilder();
    zip.add(NAME, DATA);
    zip.add("b.txt", secondData);
    const bytes = zip.finish();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const firstLocalSize = 30 + NAME_BYTES.length + DATA.length;
    const directoryStart =
      firstLocalSize + 30 + second.length + secondData.length;
    const secondCentral = directoryStart + 46 + NAME_BYTES.length;
    const end = secondCentral + 46 + second.length;
    expect(view.getUint32(directoryStart + 42, true)).toBe(0);
    expect(view.getUint32(secondCentral + 42, true)).toBe(firstLocalSize);
    expect(view.getUint16(end + 8, true)).toBe(2);
    expect(view.getUint16(end + 10, true)).toBe(2);
    expect(view.getUint32(end + 12, true)).toBe(
      46 + NAME_BYTES.length + 46 + second.length
    );
    expect(view.getUint32(end + 16, true)).toBe(directoryStart);
  });

  it("closes a single-disk archive without a comment, pointing at the directory", () => {
    const view = archive();
    expect(
      fields(view, END_START, [
        [0, 4],
        [4, 2],
        [6, 2],
        [8, 2],
        [10, 2],
        [12, 4],
        [16, 4],
        [20, 2],
      ])
    ).toEqual([
      0x06_05_4b_50,
      0,
      0,
      1,
      1,
      46 + NAME_BYTES.length,
      CENTRAL_START,
      0,
    ]);
  });
});
