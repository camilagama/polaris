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
const uploadProductMedia = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const noop = () => undefined;

vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia,
  prepareMediaUploadFile,
  uploadProductMedia,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { getVariants } },
}));

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

const FULL_IMAGE_PHRASE = "Recorte: imagem inteira.";
const HALF_PHRASE =
  "Recorte: 50% da largura por 50% da altura, a 10% da borda esquerda e 10% do topo.";
const CROP_AREA = /^Área de recorte/;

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
  uploadProductMedia.mockReset();
  getVariants.mockReset();
});

/** The panel with a picked photo and a crop area of 200 x 160 px on the screen. */
async function openArea(): Promise<HTMLElement> {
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
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  fireEvent.change(input as HTMLInputElement, {
    target: {
      files: [new File(["x"], "foto.webp", { type: "image/webp" })],
    },
  });
  const area = await screen.findByRole("button", { name: CROP_AREA });
  area.getBoundingClientRect = () =>
    ({
      bottom: 160,
      height: 160,
      left: 0,
      right: 200,
      top: 0,
      width: 200,
      x: 0,
      y: 0,
    }) as DOMRect;
  area.setPointerCapture = vi.fn();
  return area;
}

interface Point {
  x: number;
  y: number;
}

function press(area: HTMLElement, at: Point, button = 0) {
  fireEvent.pointerDown(area, {
    button,
    clientX: at.x,
    clientY: at.y,
    pointerId: 1,
  });
}

function move(area: HTMLElement, to: Point) {
  fireEvent.pointerMove(area, { clientX: to.x, clientY: to.y, pointerId: 1 });
}

function release(area: HTMLElement, at: Point, button = 0) {
  fireEvent.pointerUp(area, {
    button,
    clientX: at.x,
    clientY: at.y,
    pointerId: 1,
  });
}

function drag(area: HTMLElement, from: Point, to: Point) {
  press(area, from);
  move(area, to);
  release(area, to);
}

function phrase(): string {
  return document.getElementById("product-media-crop-state")?.textContent ?? "";
}

describe("desenhar o recorte sobre a imagem", () => {
  it("arrastar de baixo para cima e da direita para a esquerda recorta a mesma área", async () => {
    const area = await openArea();

    drag(area, { x: 120, y: 96 }, { x: 20, y: 16 });

    expect(phrase()).toBe(HALF_PHRASE);
  });

  it("soltar fora da imagem para na borda dela", async () => {
    const area = await openArea();

    drag(area, { x: 20, y: 16 }, { x: 500, y: 400 });

    expect(phrase()).toBe(
      "Recorte: 90% da largura por 90% da altura, a 10% da borda esquerda e 10% do topo."
    );
  });

  it("o botão direito não mexe no recorte escolhido", async () => {
    const area = await openArea();
    drag(area, { x: 20, y: 16 }, { x: 120, y: 96 });

    press(area, { x: 60, y: 60 }, 2);
    release(area, { x: 60, y: 60 }, 2);

    expect(phrase()).toBe(HALF_PHRASE);
  });

  it("um arrasto interrompido pelo aparelho volta à imagem inteira", async () => {
    const area = await openArea();

    press(area, { x: 20, y: 16 });
    move(area, { x: 120, y: 96 });
    expect(phrase()).toBe(HALF_PHRASE);
    fireEvent.pointerCancel(area, { pointerId: 1 });

    expect(phrase()).toBe(FULL_IMAGE_PHRASE);
  });

  it("durante o envio, nem o arrasto nem as setas mudam o recorte que foi enviado", async () => {
    uploadProductMedia.mockReturnValue(new Promise(noop));
    const area = await openArea();
    drag(area, { x: 20, y: 16 }, { x: 120, y: 96 });
    fireEvent.click(screen.getByRole("button", { name: "Enviar imagem" }));
    await screen.findByRole("button", { name: "Processando…" });

    press(area, { x: 40, y: 40 });
    expect(phrase()).toBe(HALF_PHRASE);
    release(area, { x: 40, y: 40 });
    fireEvent.keyDown(area, { key: "ArrowLeft" });

    await waitFor(() => expect(uploadProductMedia).toHaveBeenCalledTimes(1));
    expect(phrase()).toBe(HALF_PHRASE);
  });
});
