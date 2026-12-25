// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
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
const HALF_CROP = { height: 0.5, width: 0.5, x: 0.1, y: 0.1 };
const CROP_AREA = /^Área de recorte/;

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
  listProductMedia.mockResolvedValue({ media: [] });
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

function pickFile(name: string) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  fireEvent.change(input as HTMLInputElement, {
    target: { files: [new File(["x"], name, { type: "image/webp" })] },
  });
}

async function findArea(): Promise<HTMLElement> {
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
  await screen.findByText("Imagens associadas");
  pickFile("foto.webp");
  return await findArea();
}

interface Point {
  x: number;
  y: number;
}

function press(area: HTMLElement, at: Point, pointerId = 1) {
  fireEvent.pointerDown(area, {
    button: 0,
    clientX: at.x,
    clientY: at.y,
    pointerId,
  });
}

function move(area: HTMLElement, to: Point, pointerId = 1) {
  fireEvent.pointerMove(area, { clientX: to.x, clientY: to.y, pointerId });
}

function release(area: HTMLElement, at: Point) {
  fireEvent.pointerUp(area, {
    button: 0,
    clientX: at.x,
    clientY: at.y,
    pointerId: 1,
  });
}

function cancel(area: HTMLElement, pointerId = 1) {
  fireEvent.pointerCancel(area, { pointerId });
}

/** A finger that lands on the photo and scrolls the page: the device takes the gesture away. */
function scrollOver(area: HTMLElement) {
  press(area, { x: 100, y: 120 });
  move(area, { x: 104, y: 60 });
  cancel(area);
}

function chooseHalf(area: HTMLElement) {
  press(area, { x: 20, y: 16 });
  move(area, { x: 120, y: 96 });
  release(area, { x: 120, y: 96 });
}

function phrase(): string {
  return document.getElementById("product-media-crop-state")?.textContent ?? "";
}

async function send(attempt: number) {
  fireEvent.click(screen.getByRole("button", { name: "Enviar imagem" }));
  await waitFor(() =>
    expect(uploadProductMedia).toHaveBeenCalledTimes(attempt)
  );
  await screen.findByRole("button", { name: "Enviar imagem" });
}

function sent(attempt: number) {
  return uploadProductMedia.mock.calls[attempt - 1]?.[0] as {
    crop: typeof HALF_CROP;
    uploadCommandId: string;
  };
}

describe("gesto que o aparelho cancela sobre a foto", () => {
  it("um toque cancelado sem movimento deixa o recorte escolhido", async () => {
    const area = await openArea();
    chooseHalf(area);

    press(area, { x: 100, y: 120 });
    cancel(area);

    expect(phrase()).toBe(HALF_PHRASE);
    // the gesture is over: a mouse passing by draws nothing
    move(area, { x: 180, y: 140 });
    expect(phrase()).toBe(HALF_PHRASE);
  });

  it("um toque cancelado depois de se mover deixa o recorte escolhido", async () => {
    const area = await openArea();
    chooseHalf(area);

    scrollOver(area);

    expect(phrase()).toBe(HALF_PHRASE);
  });

  it("deixa o recorte ajustado pelas setas", async () => {
    const area = await openArea();
    fireEvent.keyDown(area, { key: "ArrowLeft" });
    fireEvent.keyDown(area, { key: "ArrowUp" });
    const adjusted = phrase();
    expect(adjusted).not.toBe(FULL_IMAGE_PHRASE);

    scrollOver(area);

    expect(phrase()).toBe(adjusted);
  });

  it("deixa a imagem inteira depois de 'Imagem inteira'", async () => {
    const area = await openArea();
    chooseHalf(area);
    fireEvent.click(screen.getByRole("button", { name: "Imagem inteira" }));

    scrollOver(area);

    expect(phrase()).toBe(FULL_IMAGE_PHRASE);
  });

  it("dois dedos (pinça) deixam o recorte de antes do primeiro", async () => {
    const area = await openArea();
    chooseHalf(area);

    press(area, { x: 60, y: 60 }, 1);
    press(area, { x: 140, y: 100 }, 2);
    move(area, { x: 180, y: 140 }, 2);
    cancel(area, 1);
    cancel(area, 2);

    expect(phrase()).toBe(HALF_PHRASE);
  });

  it("o recorte enviado é o escolhido", async () => {
    uploadProductMedia.mockRejectedValue(new Error("sem resposta"));
    const area = await openArea();
    chooseHalf(area);

    scrollOver(area);
    await send(1);

    expect(sent(1).crop).toEqual(HALF_CROP);
  });

  it("depois de um envio em dúvida, a nova tentativa é o mesmo envio", async () => {
    uploadProductMedia.mockRejectedValue(new Error("sem resposta"));
    const area = await openArea();
    chooseHalf(area);
    await send(1);

    scrollOver(area);
    await send(2);

    expect(sent(2).uploadCommandId).toBe(sent(1).uploadCommandId);
    expect(sent(2).crop).toEqual(sent(1).crop);
  });

  it("cancelado durante o envio, fica na tela o que foi enviado e a nova tentativa o repete", async () => {
    let refuse: (cause: Error) => void = noop;
    uploadProductMedia.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        })
    );
    const area = await openArea();
    chooseHalf(area);

    // the second finger sends while the first one is still drawing
    press(area, { x: 40, y: 40 });
    move(area, { x: 180, y: 140 });
    const drawn = phrase();
    fireEvent.click(screen.getByRole("button", { name: "Enviar imagem" }));
    await screen.findByRole("button", { name: "Processando…" });
    cancel(area);

    expect(phrase()).toBe(drawn);
    refuse(new Error("sem resposta"));
    await screen.findByRole("button", { name: "Enviar imagem" });
    uploadProductMedia.mockRejectedValue(new Error("sem resposta"));
    await send(2);
    expect(sent(2).uploadCommandId).toBe(sent(1).uploadCommandId);
    expect(sent(2).crop).toEqual(sent(1).crop);
  });

  it("cancelado depois de um envio que já falhou, a nova tentativa repete esse envio", async () => {
    uploadProductMedia.mockRejectedValue(new Error("sem resposta"));
    const area = await openArea();
    chooseHalf(area);
    press(area, { x: 40, y: 40 });
    move(area, { x: 180, y: 140 });
    const drawn = phrase();
    await send(1);

    cancel(area);
    await send(2);

    expect(phrase()).toBe(drawn);
    expect(sent(2).uploadCommandId).toBe(sent(1).uploadCommandId);
    expect(sent(2).crop).toEqual(sent(1).crop);
  });

  it.each([
    [
      "Imagem inteira",
      () =>
        fireEvent.click(screen.getByRole("button", { name: "Imagem inteira" })),
    ],
    [
      "uma seta",
      (area: HTMLElement) => fireEvent.keyDown(area, { key: "ArrowLeft" }),
    ],
  ])(
    "o que %s fez com o dedo na foto fica depois do cancelamento",
    async (_name, act) => {
      uploadProductMedia.mockRejectedValue(new Error("sem resposta"));
      const area = await openArea();
      chooseHalf(area);
      await send(1);
      press(area, { x: 40, y: 40 });
      act(area);
      const left = phrase();

      cancel(area);
      await send(2);

      expect(phrase()).toBe(left);
      expect(sent(2).uploadCommandId).not.toBe(sent(1).uploadCommandId);
    }
  );

  describe("variante marcada com o dedo na foto", () => {
    async function openWithVariant(): Promise<HTMLElement> {
      uploadProductMedia.mockRejectedValue(new Error("sem resposta"));
      getVariants.mockResolvedValue({
        configured: true,
        options: [],
        productId: "p1",
        productVersion: 1,
        variants: [
          {
            id: "v1",
            isDefault: false,
            values: [{ optionName: "cor", optionValueName: "Azul" }],
          },
        ],
      });
      const area = await openArea();
      await screen.findByText("Azul");
      chooseHalf(area);
      await send(1);
      press(area, { x: 40, y: 40 });
      fireEvent.click(screen.getByText("Azul"));
      return area;
    }

    it("no cancelamento, volta o recorte e o envio é outro, com a variante", async () => {
      const area = await openWithVariant();

      cancel(area);
      await send(2);

      expect(sent(2).crop).toEqual(HALF_CROP);
      expect(sent(2)).toMatchObject({ variantIds: ["v1"] });
      expect(sent(2).uploadCommandId).not.toBe(sent(1).uploadCommandId);
    });

    it("ao soltar sem arrastar, o toque termina na imagem inteira", async () => {
      const area = await openWithVariant();

      release(area, { x: 40, y: 40 });

      expect(phrase()).toBe(FULL_IMAGE_PHRASE);
    });
  });

  it("solto durante o envio, o gesto seguinte não volta ao recorte de antes dele", async () => {
    let refuse: (cause: Error) => void = noop;
    uploadProductMedia.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        })
    );
    const area = await openArea();
    chooseHalf(area);
    press(area, { x: 40, y: 40 });
    move(area, { x: 180, y: 140 });
    const drawn = phrase();
    fireEvent.click(screen.getByRole("button", { name: "Enviar imagem" }));
    await screen.findByRole("button", { name: "Processando…" });
    release(area, { x: 180, y: 140 });
    refuse(new Error("sem resposta"));
    await screen.findByRole("button", { name: "Enviar imagem" });

    scrollOver(area);

    expect(phrase()).toBe(drawn);
  });

  it("o toque que ficou aberto numa foto não traz o identificador dela para a seguinte", async () => {
    uploadProductMedia.mockRejectedValue(new Error("sem resposta"));
    const area = await openArea();
    await send(1);
    // the finger never leaves: the photo is replaced under it
    press(area, { x: 100, y: 120 });
    pickFile("outra.webp");
    await screen.findByText("outra.webp");
    const next = await findArea();

    scrollOver(next);
    await send(2);

    expect(sent(2).uploadCommandId).not.toBe(sent(1).uploadCommandId);
    expect(phrase()).toBe(FULL_IMAGE_PHRASE);
  });
});
