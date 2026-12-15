// @vitest-environment happy-dom
import type {
  ProductMediaAssetReadModel,
  ProductReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductMediaPanel } from "./product-media-panel";

const listProductMedia = vi.hoisted(() => vi.fn());
const prepareMediaUploadFile = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const noop = () => undefined;

vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia,
  prepareMediaUploadFile,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { getVariants } },
}));

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

const FULL_IMAGE_PHRASE = "Recorte: imagem inteira.";
const CROP_AREA = /^Área de recorte/;
const PARTIAL_PHRASE = /^Recorte: .* da largura por .* da altura/;

const existing = {
  assetId: "0199c2d0-0000-7000-8000-000000000010",
  byteSize: 300_000,
  contentType: "image/webp",
  createdAt: "2026-10-14T12:00:00.000Z",
  height: 800,
  position: 0,
  variantIds: [],
  width: 1000,
} satisfies ProductMediaAssetReadModel;

beforeEach(() => {
  class DecodedImage {
    naturalHeight = 800;
    naturalWidth = 1000;
    src = "";
    decode() {
      return Promise.resolve();
    }
  }
  vi.stubGlobal("Image", DecodedImage);
  URL.createObjectURL = () => "blob:foto";
  URL.revokeObjectURL = noop;
  prepareMediaUploadFile.mockImplementation((file: File) =>
    Promise.resolve(file)
  );
  listProductMedia.mockResolvedValue({ media: [existing] });
  getVariants.mockResolvedValue({
    configured: false,
    options: [],
    productId: "p1",
    productVersion: 1,
    variants: [],
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  URL.createObjectURL = urlOriginals.createObjectURL;
  URL.revokeObjectURL = urlOriginals.revokeObjectURL;
  listProductMedia.mockReset();
  prepareMediaUploadFile.mockReset();
  getVariants.mockReset();
});

function pickPhoto(name: string) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  fireEvent.change(input as HTMLInputElement, {
    target: { files: [new File(["x"], name, { type: "image/webp" })] },
  });
}

async function openPanelWithPhoto() {
  render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductMediaPanel
        organizationId="o1"
        product={{ id: "p1", name: "Camiseta" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
  await screen.findByText("Imagem 1 de 1");
  pickPhoto("foto.webp");
  return screen.findByRole("button", { name: CROP_AREA });
}

function phrase(): string {
  return document.getElementById("product-media-crop-state")?.textContent ?? "";
}

function describedPhrase(button: HTMLElement): string {
  return (button.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id))
    .find((element) => element?.getAttribute("role") === "status")
    ?.textContent as string;
}

describe("a frase do recorte no painel de imagens", () => {
  it("depois de uma seta, a frase e a descrição do botão dizem o recorte novo", async () => {
    const area = await openPanelWithPhoto();
    expect(phrase()).toBe(FULL_IMAGE_PHRASE);

    fireEvent.keyDown(area, { key: "ArrowLeft" });

    expect(phrase()).not.toBe(FULL_IMAGE_PHRASE);
    expect(phrase()).toMatch(PARTIAL_PHRASE);
    expect(describedPhrase(area)).toBe(phrase());
  });

  it("depois de uma seta, tocar em Imagem inteira volta à frase da imagem inteira", async () => {
    const area = await openPanelWithPhoto();
    fireEvent.keyDown(area, { key: "ArrowLeft" });
    expect(phrase()).not.toBe(FULL_IMAGE_PHRASE);

    fireEvent.click(screen.getByRole("button", { name: "Imagem inteira" }));

    await waitFor(() => expect(phrase()).toBe(FULL_IMAGE_PHRASE));
    expect(describedPhrase(area)).toBe(FULL_IMAGE_PHRASE);
  });

  it("depois de uma seta, escolher outra foto volta à frase da imagem inteira", async () => {
    const area = await openPanelWithPhoto();
    fireEvent.keyDown(area, { key: "ArrowLeft" });
    expect(phrase()).not.toBe(FULL_IMAGE_PHRASE);

    pickPhoto("outra.webp");

    await waitFor(() => expect(phrase()).toBe(FULL_IMAGE_PHRASE));
  });
});
