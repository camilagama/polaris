import {
  MediaImageTooLargeError,
  UnsupportedMediaImageError,
} from "@polaris/domain/catalog/media";
import { describe, expect, it, vi } from "vitest";
import {
  prepareMediaUploadFile,
  prepareMediaUploadMaster,
} from "./media-upload";

const MAX_BYTES = 20_000_000;

const crop = { height: 0.5, width: 0.5, x: 0.25, y: 0.25 };

const jpegBlob = (bytes: number) =>
  new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });

const emptyRasterize = () => vi.fn(async () => new Blob());

describe("prepareMediaUploadFile: the type comes from the extension when the picker sends none", () => {
  it.each([
    ["foto.JPG", "image/jpeg"],
    ["foto.jpeg", "image/jpeg"],
    ["foto.png", "image/png"],
    ["foto.webp", "image/webp"],
  ])("types %s as %s and keeps the name and the date", async (name, type) => {
    const source = new File(["x"], name, { lastModified: 456, type: "" });
    const rasterizeHeic = emptyRasterize();

    const prepared = await prepareMediaUploadFile(source, { rasterizeHeic });

    expect(prepared.type).toBe(type);
    expect(prepared.name).toBe(name);
    expect(prepared.lastModified).toBe(456);
    expect(rasterizeHeic).not.toHaveBeenCalled();
  });

  it.each(["foto.gif", "foto", "foto.jpg.exe"])(
    "rejects %s with no type",
    async (name) => {
      const source = new File(["x"], name, { type: "" });

      await expect(prepareMediaUploadFile(source)).rejects.toBeInstanceOf(
        UnsupportedMediaImageError
      );
    }
  );

  it.each(["IMG_1.HEIC", "IMG_1.heif"])(
    "sends %s with no type to the HEIC conversion",
    async (name) => {
      const source = new File(["x"], name, { lastModified: 789, type: "" });
      const rasterizeHeic = vi.fn(async () => jpegBlob(3));

      const prepared = await prepareMediaUploadFile(source, { rasterizeHeic });

      expect(rasterizeHeic).toHaveBeenCalledTimes(1);
      expect(prepared.name).toBe("IMG_1.jpg");
      expect(prepared.type).toBe("image/jpeg");
      expect(prepared.lastModified).toBe(789);
    }
  );
});

describe("prepareMediaUploadFile: the byte limit", () => {
  it("accepts exactly 20,000,000 bytes and returns the same file", async () => {
    const source = new File([new Uint8Array(MAX_BYTES)], "a.jpg", {
      type: "image/jpeg",
    });

    await expect(prepareMediaUploadFile(source)).resolves.toBe(source);
  });

  it("rejects 20,000,001 bytes", async () => {
    const source = new File([new Uint8Array(MAX_BYTES + 1)], "a.jpg", {
      type: "image/jpeg",
    });

    await expect(prepareMediaUploadFile(source)).rejects.toBeInstanceOf(
      MediaImageTooLargeError
    );
  });

  it("rejects an empty file, and an empty HEIC never reaches the conversion", async () => {
    const empty = new File([], "a.jpg", { type: "image/jpeg" });
    const emptyHeic = new File([], "a.heic", { type: "image/heic" });
    const rasterizeHeic = emptyRasterize();

    await expect(
      prepareMediaUploadFile(empty, { rasterizeHeic })
    ).rejects.toBeInstanceOf(UnsupportedMediaImageError);
    await expect(
      prepareMediaUploadFile(emptyHeic, { rasterizeHeic })
    ).rejects.toBeInstanceOf(UnsupportedMediaImageError);
    expect(rasterizeHeic).not.toHaveBeenCalled();
  });
});

describe("prepareMediaUploadFile: what the HEIC conversion returns", () => {
  const heic = () => new File(["x"], "photo.heic", { type: "image/heic" });

  it("rejects a JPEG of 20,000,001 bytes as too large", async () => {
    await expect(
      prepareMediaUploadFile(heic(), {
        rasterizeHeic: async () => jpegBlob(MAX_BYTES + 1),
      })
    ).rejects.toBeInstanceOf(MediaImageTooLargeError);
  });

  it("accepts a JPEG of exactly 20,000,000 bytes", async () => {
    const prepared = await prepareMediaUploadFile(heic(), {
      rasterizeHeic: async () => jpegBlob(MAX_BYTES),
    });

    expect(prepared.size).toBe(MAX_BYTES);
    expect(prepared.type).toBe("image/jpeg");
    expect(prepared.name).toBe("photo.jpg");
  });

  it("rejects a non-empty PNG as an unsupported format", async () => {
    await expect(
      prepareMediaUploadFile(heic(), {
        rasterizeHeic: async () => new Blob(["png"], { type: "image/png" }),
      })
    ).rejects.toBeInstanceOf(UnsupportedMediaImageError);
  });
});

describe("prepareMediaUploadMaster: the byte limit of the cropped master", () => {
  const source = () =>
    new File(["png-bytes"], "foto.png", { type: "image/png" });

  it("accepts a master of exactly 20,000,000 bytes", async () => {
    const renderMaster = vi.fn(async () => jpegBlob(MAX_BYTES));

    const prepared = await prepareMediaUploadMaster(source(), crop, {
      renderMaster,
    });

    expect(prepared.type).toBe("image/jpeg");
    expect(prepared.name).toBe("foto.jpg");
    expect(prepared.size).toBe(MAX_BYTES);
  });

  it("rejects a master of 20,000,001 bytes", async () => {
    const renderMaster = vi.fn(async () => jpegBlob(MAX_BYTES + 1));

    await expect(
      prepareMediaUploadMaster(source(), crop, { renderMaster })
    ).rejects.toBeInstanceOf(MediaImageTooLargeError);
  });
});
