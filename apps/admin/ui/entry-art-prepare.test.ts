import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cropBox,
  type EntryArtFocus,
  MAX_INPUT_BYTES,
  prepareEntryArt,
} from "./entry-art-prepare";
import { fakeImaging, photo } from "./test-imaging";

/**
 * What the operator's browser does to a picture before it is sent (ADR 0108): the 4:5 box of the chosen framing, a
 * large JPEG of 1200 to 1600 px of width, never enlarged, and a small one of exactly 800 x 1000. What the browser
 * cannot use is refused here, with nothing sent.
 */

let imaging: ReturnType<typeof fakeImaging>;

beforeEach(() => {
  imaging = fakeImaging();
  vi.stubGlobal("createImageBitmap", imaging.createImageBitmap);
});

afterEach(() => vi.unstubAllGlobals());

const prepare = (file: File, focus: EntryArtFocus = "center") =>
  prepareEntryArt(imaging.document, file, focus);

describe("the 4:5 box of each framing", () => {
  it.each([
    ["center", 800, 0],
    ["left", 0, 0],
    ["right", 1600, 0],
    ["top", 800, 0],
    ["bottom", 800, 0],
  ] as const)("of a wide picture, %s", (focus, x, y) => {
    expect(cropBox({ height: 3000, width: 4000 }, focus)).toEqual({
      height: 3000,
      width: 2400,
      x,
      y,
    });
  });

  it.each([
    ["center", 0, 750],
    ["top", 0, 0],
    ["bottom", 0, 1500],
    ["left", 0, 750],
    ["right", 0, 750],
  ] as const)("of a tall picture, %s", (focus, x, y) => {
    expect(cropBox({ height: 4000, width: 2000 }, focus)).toEqual({
      height: 2500,
      width: 2000,
      x,
      y,
    });
  });
});

describe("the two files prepared", () => {
  it("are JPEG at 0.85, the large one no wider than 1600 and the small one 800 x 1000, from the box", async () => {
    const answer = await prepare(photo(4000, 3000), "left");

    expect(answer.ok).toBe(true);
    expect(imaging.drawn).toEqual([
      {
        box: [0, 0, 2400, 3000],
        height: 2000,
        quality: 0.85,
        type: "image/jpeg",
        width: 1600,
      },
      {
        box: [0, 0, 2400, 3000],
        height: 1000,
        quality: 0.85,
        type: "image/jpeg",
        width: 800,
      },
    ]);
  });

  it("reads the orientation of the photo and lets go of the decoded picture", async () => {
    await prepare(photo(2000, 2500));

    expect(imaging.decodes).toEqual([{ imageOrientation: "from-image" }]);
    expect(imaging.open).toBe(0);
  });

  it("paints a white ground first", async () => {
    await prepare(photo(2000, 2500));

    expect(imaging.fills).toEqual(["#fff", "#fff"]);
  });

  it.each([
    [1200, 1500, 1200, 1500],
    [1201, 2000, 1201, 1501],
    [1500, 1875, 1500, 1875],
    [1700, 3000, 1600, 2000],
  ])(
    "of %i x %i, the large one is %i x %i: never enlarged",
    async (width, height, largeWidth, largeHeight) => {
      await prepare(photo(width, height));

      expect(imaging.drawn[0]).toMatchObject({
        height: largeHeight,
        width: largeWidth,
      });
    }
  );

  it("narrows the large file, and only then lowers the quality, until it fits the 1 MiB of the server", async () => {
    imaging.weigh = ({ quality, width }) =>
      width > 1200 || (width === 1200 && quality > 0.75)
        ? 1024 * 1024 + 1
        : 1024 * 1024;

    const answer = await prepare(photo(3000, 3750));

    expect(answer.ok).toBe(true);
    expect(imaging.drawn.map(({ quality, width }) => [width, quality])).toEqual(
      [
        [1600, 0.85],
        [1400, 0.85],
        [1200, 0.85],
        [1200, 0.75],
        [800, 0.85],
      ]
    );
  });

  it("is refused as failed when no attempt fits", async () => {
    imaging.weigh = () => 1024 * 1024 + 1;

    expect(await prepare(photo(3000, 3750))).toEqual({
      ok: false,
      problem: "failed",
    });
  });

  it("is refused as failed when the browser draws nothing", async () => {
    imaging.blind = true;

    expect(await prepare(photo(3000, 3750))).toEqual({
      ok: false,
      problem: "failed",
    });
    expect(imaging.open).toBe(0);
  });
});

describe("what is refused in the browser", () => {
  it.each(["image/gif", "image/heic", "image/svg+xml", "text/plain", ""])(
    "a file of type %j, without decoding it",
    async (type) => {
      expect(await prepare(photo(2000, 2500, { type }))).toEqual({
        ok: false,
        problem: "format",
      });
      expect(imaging.decodes).toEqual([]);
    }
  );

  it.each(["image/jpeg", "image/png", "image/webp"])(
    "but %s is taken",
    async (type) => {
      expect((await prepare(photo(2000, 2500, { type }))).ok).toBe(true);
    }
  );

  it("a file over 10 MB, without decoding it", async () => {
    expect(MAX_INPUT_BYTES).toBe(10 * 1024 * 1024);
    expect(
      await prepare(photo(2000, 2500, { bytes: MAX_INPUT_BYTES + 1 }))
    ).toEqual({ ok: false, problem: "too_big" });
    expect(imaging.decodes).toEqual([]);
    expect(
      (await prepare(photo(2000, 2500, { bytes: MAX_INPUT_BYTES }))).ok
    ).toBe(true);
  });

  it.each([
    [1199, 1500],
    [1200, 1499],
    [4000, 1499],
    [1199, 4000],
  ])("a %i x %i picture, too small after the box", async (width, height) => {
    expect(await prepare(photo(width, height))).toEqual({
      ok: false,
      problem: "too_small",
    });
    expect(imaging.drawn).toEqual([]);
    expect(imaging.open).toBe(0);
  });

  it("a file the browser cannot read", async () => {
    imaging.unreadable = true;

    expect(await prepare(photo(2000, 2500))).toEqual({
      ok: false,
      problem: "format",
    });
  });
});
