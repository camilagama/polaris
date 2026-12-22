import {
  InvalidMediaCropError,
  UnsupportedMediaImageError,
} from "@polaris/domain/catalog/media";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  prepareMediaUploadFile,
  prepareMediaUploadMaster,
} from "./media-upload";

interface DrawCall {
  args: unknown[];
}

interface Canvas {
  getContext: (kind: string) => unknown;
  height: number;
  toBlob: (
    done: (blob: Blob | null) => void,
    type: string,
    quality: number
  ) => void;
  width: number;
}

const draws: DrawCall[] = [];
const fills: number[][] = [];
const order: string[] = [];
let smoothing: { enabled?: boolean; quality?: string } = {};
let painted: { fillStyle?: string } = {};
let encoded: { quality?: number; type?: string } = {};
let canvases: Canvas[] = [];
let blobFor: () => Blob | null = () =>
  new Blob(["jpeg-bytes"], { type: "image/jpeg" });
let hasContext = true;

function fakeCanvas(): Canvas {
  const context = {
    drawImage: (...args: unknown[]) => {
      order.push("draw");
      draws.push({ args });
    },
    fillRect: (...args: number[]) => {
      order.push("fill");
      fills.push(args);
    },
    set fillStyle(value: string) {
      painted.fillStyle = value;
    },
    set imageSmoothingEnabled(value: boolean) {
      smoothing.enabled = value;
    },
    set imageSmoothingQuality(value: string) {
      smoothing.quality = value;
    },
  };
  const canvas: Canvas = {
    getContext: () => (hasContext ? context : null),
    height: 0,
    toBlob: (done, type, quality) => {
      encoded.type = type;
      encoded.quality = quality;
      done(blobFor());
    },
    width: 0,
  };
  canvases.push(canvas);
  return canvas;
}

function stubBitmap(width: number, height: number) {
  const close = vi.fn();
  const bitmap = { close, height, width };
  const createImageBitmap = vi.fn(async () => bitmap);
  vi.stubGlobal("createImageBitmap", createImageBitmap);
  return { bitmap, close, createImageBitmap };
}

class FakeImage {
  complete = false;
  naturalHeight = 0;
  naturalWidth = 0;
  static next = { height: 600, width: 800 };
  static outcome: "error" | "load" = "load";
  private readonly listeners = new Map<string, () => void>();
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
  set src(_value: string) {
    this.naturalHeight = FakeImage.next.height;
    this.naturalWidth = FakeImage.next.width;
    queueMicrotask(() => this.listeners.get(FakeImage.outcome)?.());
  }
}

const crop = { height: 0.5, width: 0.5, x: 0.25, y: 0.25 };
const png = () => new File(["png"], "foto.png", { type: "image/png" });

describe("the master drawn in the browser", () => {
  let revoke: ReturnType<typeof vi.fn<(url: string) => void>>;

  beforeEach(() => {
    draws.length = 0;
    fills.length = 0;
    order.length = 0;
    canvases = [];
    hasContext = true;
    blobFor = () => new Blob(["jpeg-bytes"], { type: "image/jpeg" });
    smoothing = {};
    painted = {};
    encoded = {};
    vi.stubGlobal("document", { createElement: fakeCanvas });
    vi.stubGlobal("Image", FakeImage);
    revoke = vi.fn<(url: string) => void>();
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fake");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(revoke);
    FakeImage.next = { height: 600, width: 800 };
    FakeImage.outcome = "load";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("draws the crop upright, scaled down, over white, smoothed, and encodes it at 0.9", async () => {
    const { bitmap, close, createImageBitmap } = stubBitmap(4000, 3000);

    const master = await prepareMediaUploadMaster(png(), crop);

    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(File), {
      imageOrientation: "from-image",
    });
    expect([canvases[0]?.width, canvases[0]?.height]).toEqual([1200, 900]);
    expect(painted.fillStyle).toBe("white");
    expect(fills).toEqual([[0, 0, 1200, 900]]);
    expect(order).toEqual(["fill", "draw"]);
    expect(smoothing).toEqual({ enabled: true, quality: "high" });
    expect(draws[0]?.args).toEqual([
      bitmap,
      1000,
      750,
      2000,
      1500,
      0,
      0,
      1200,
      900,
    ]);
    expect(encoded).toEqual({ quality: 0.9, type: "image/jpeg" });
    expect(close).toHaveBeenCalledTimes(1);
    expect(master.type).toBe("image/jpeg");
    expect(master.name).toBe("foto.jpg");
    await expect(master.text()).resolves.toBe("jpeg-bytes");
  });

  it("answers an invalid crop as it is, and still lets the image go", async () => {
    const { close } = stubBitmap(4000, 3000);

    await expect(
      prepareMediaUploadMaster(png(), { height: 1, width: 0.5, x: 0.9, y: 0 })
    ).rejects.toBeInstanceOf(InvalidMediaCropError);

    expect(close).toHaveBeenCalledTimes(1);
  });

  it("answers an unsupported image when the canvas gives no JPEG, and lets the image go", async () => {
    const { close } = stubBitmap(4000, 3000);
    blobFor = () => new Blob(["x"], { type: "image/png" });

    await expect(prepareMediaUploadMaster(png(), crop)).rejects.toBeInstanceOf(
      UnsupportedMediaImageError
    );

    expect(close).toHaveBeenCalledTimes(1);
  });

  it("answers an unsupported image when the page has no drawing context", async () => {
    stubBitmap(4000, 3000);
    hasContext = false;

    await expect(prepareMediaUploadMaster(png(), crop)).rejects.toBeInstanceOf(
      UnsupportedMediaImageError
    );
  });

  it("rasterizes a HEIC photo at its full size, drawn from the corner, at 0.92", async () => {
    const { bitmap, close } = stubBitmap(3024, 4032);
    const file = new File(["heic"], "IMG_1.HEIC", { type: "image/heic" });
    const prepared = await prepareMediaUploadFile(file);

    expect(prepared.name).toBe("IMG_1.jpg");
    expect(prepared.type).toBe("image/jpeg");
    expect([canvases[0]?.width, canvases[0]?.height]).toEqual([3024, 4032]);
    expect(draws[0]?.args).toEqual([bitmap, 0, 0]);
    expect(encoded).toEqual({ quality: 0.92, type: "image/jpeg" });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("answers an unsupported image when the HEIC raster has no drawing context", async () => {
    stubBitmap(100, 100);
    hasContext = false;

    await expect(
      prepareMediaUploadFile(
        new File(["heic"], "a.heic", { type: "image/heic" })
      )
    ).rejects.toBeInstanceOf(UnsupportedMediaImageError);
  });

  describe("when the bitmap cannot be decoded and the image element does it", () => {
    beforeEach(() => {
      vi.stubGlobal(
        "createImageBitmap",
        vi.fn(() => Promise.reject(new Error("no bitmap")))
      );
    });

    it("draws from the element and lets its address go", async () => {
      const master = await prepareMediaUploadMaster(png(), crop);

      expect(master.type).toBe("image/jpeg");
      expect(draws[0]?.args.slice(1, 5)).toEqual([200, 150, 400, 300]);
      expect(revoke).toHaveBeenCalledTimes(1);
      expect(revoke).toHaveBeenCalledWith("blob:fake");
    });

    it("lets the address go when the element cannot load the file", async () => {
      FakeImage.outcome = "error";

      await expect(
        prepareMediaUploadMaster(png(), crop)
      ).rejects.toBeInstanceOf(UnsupportedMediaImageError);

      expect(revoke).toHaveBeenCalledTimes(1);
      expect(revoke).toHaveBeenCalledWith("blob:fake");
    });

    it("refuses an element with a width of zero, and lets its address go", async () => {
      FakeImage.next = { height: 600, width: 0 };

      await expect(
        prepareMediaUploadMaster(png(), crop)
      ).rejects.toBeInstanceOf(UnsupportedMediaImageError);

      expect(revoke).toHaveBeenCalledTimes(1);
    });

    it("refuses an element with a height of zero, and lets its address go", async () => {
      FakeImage.next = { height: 0, width: 800 };

      await expect(
        prepareMediaUploadMaster(png(), crop)
      ).rejects.toBeInstanceOf(UnsupportedMediaImageError);

      expect(revoke).toHaveBeenCalledTimes(1);
    });
  });
});
