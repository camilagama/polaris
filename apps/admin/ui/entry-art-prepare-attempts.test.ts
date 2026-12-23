import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareEntryArt } from "./entry-art-prepare";
import { fakeImaging, photo } from "./test-imaging";

const OVER_CEILING = 1024 * 1024 + 1;

let imaging: ReturnType<typeof fakeImaging>;

beforeEach(() => {
  imaging = fakeImaging();
  vi.stubGlobal("createImageBitmap", imaging.createImageBitmap);
});

afterEach(() => vi.unstubAllGlobals());

const prepare = () =>
  prepareEntryArt(imaging.document, photo(3000, 3750), "center");

describe("the attempts at each prepared file", () => {
  it("tries 0.65 last, at the narrowest width, for the large file", async () => {
    imaging.weigh = ({ quality, width }) =>
      width > 800 && quality > 0.65 ? OVER_CEILING : 100;

    const answer = await prepare();

    expect(answer.ok).toBe(true);
    expect(imaging.drawn.map(({ quality, width }) => [width, quality])).toEqual(
      [
        [1600, 0.85],
        [1400, 0.85],
        [1200, 0.85],
        [1200, 0.75],
        [1200, 0.65],
        [800, 0.85],
      ]
    );
  });

  it("is refused as failed when only the small file does not fit", async () => {
    imaging.weigh = ({ width }) => (width === 800 ? OVER_CEILING : 100);

    expect(await prepare()).toEqual({ ok: false, problem: "failed" });
  });

  it("is refused as failed, not as a wrong format, when drawing throws", async () => {
    imaging.document.createElement = () => {
      throw new Error("out of memory");
    };

    expect(await prepare()).toEqual({ ok: false, problem: "failed" });
    expect(imaging.open).toBe(0);
  });

  it("scales the picture with high smoothing", async () => {
    const create = imaging.document.createElement.bind(imaging.document);
    const canvases: HTMLCanvasElement[] = [];
    imaging.document.createElement = (() => {
      const canvas = create("canvas");
      canvases.push(canvas);
      return canvas;
    }) as Document["createElement"];

    await prepare();

    expect(
      canvases.map(
        (canvas) => canvas.getContext("2d")?.imageSmoothingQuality ?? null
      )
    ).toEqual(["high", "high"]);
  });
});
