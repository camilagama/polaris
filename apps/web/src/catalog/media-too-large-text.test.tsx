// @vitest-environment happy-dom

import type {
  ProductMediaAssetReadModel,
  ProductReadModel,
} from "@polaris/contracts";
import {
  MAX_MEDIA_INPUT_BYTES,
  MediaImageTooLargeError,
} from "@polaris/domain/catalog/media";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { MediaUploadHttpError } from "../lib/media-upload";
import {
  describeMediaFailure,
  MEDIA_IMAGE_TOO_LARGE_TEXT,
} from "./media-commands-model";
import { ProductMediaPanel } from "./product-media-panel";

const listProductMedia = vi.hoisted(() => vi.fn());
const prepareMediaUploadFile = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());

vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia,
  prepareMediaUploadFile,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { getVariants } },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  listProductMedia.mockReset();
  prepareMediaUploadFile.mockReset();
  getVariants.mockReset();
});

const LITERAL = "A imagem original ultrapassa 20 MB. Escolha um arquivo menor.";

const image = {
  assetId: "0199c2d0-0000-7000-8000-000000000010",
  byteSize: 300_000,
  contentType: "image/webp",
  createdAt: "2026-10-14T12:00:00.000Z",
  height: 800,
  position: 0,
  variantIds: [],
  width: 1000,
} satisfies ProductMediaAssetReadModel;

describe("a frase de imagem grande demais", () => {
  it("é a frase de hoje e leva o limite do domínio em MB", () => {
    expect(MEDIA_IMAGE_TOO_LARGE_TEXT).toBe(LITERAL);
    expect(MEDIA_IMAGE_TOO_LARGE_TEXT).toContain(
      `${MAX_MEDIA_INPUT_BYTES / 1_000_000} MB`
    );
  });

  it("a recusa do Worker diz a mesma frase", () => {
    const failure = describeMediaFailure(
      "upload",
      new MediaUploadHttpError("media_image_too_large", 413)
    );
    expect(failure.message).toBe(MEDIA_IMAGE_TOO_LARGE_TEXT);
  });

  it("a recusa do próprio navegador, no painel, diz a mesma frase", async () => {
    getVariants.mockResolvedValue({
      configured: false,
      options: [],
      productId: "p1",
      productVersion: 1,
      variants: [],
    });
    listProductMedia.mockResolvedValue({ media: [image] });
    prepareMediaUploadFile.mockRejectedValue(new MediaImageTooLargeError());
    vi.stubGlobal(
      "Image",
      class {
        naturalHeight = 800;
        naturalWidth = 1000;
        src = "";
        decode() {
          return Promise.resolve();
        }
      }
    );
    render(
      <StaticOrganizationProvider
        organization={{
          id: "o1",
          name: "Loja",
          role: "owner",
          timezone: "UTC",
        }}
      >
        <ProductMediaPanel
          organizationId="o1"
          product={{ id: "p1", name: "Camiseta" } as ProductReadModel}
        />
      </StaticOrganizationProvider>
    );
    await screen.findByText("Imagem 1 de 1");
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input as HTMLInputElement, {
      target: {
        files: [new File(["x"], "foto.webp", { type: "image/webp" })],
      },
    });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(MEDIA_IMAGE_TOO_LARGE_TEXT);
  });
});
