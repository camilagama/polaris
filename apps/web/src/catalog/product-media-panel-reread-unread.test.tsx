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
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { MediaUploadHttpError } from "../lib/media-upload";
import {
  describeMediaFailure,
  PRODUCT_IMAGES_LIMIT_REACHED,
  STORE_IMAGES_LIMIT_REACHED,
  unreadRefusalMessage,
} from "./media-commands-model";
import { ProductMediaPanel } from "./product-media-panel";

const listProductMedia = vi.hoisted(() => vi.fn());
const removeProductMedia = vi.hoisted(() => vi.fn());
const reorderProductMedia = vi.hoisted(() => vi.fn());
const prepareMediaUploadFile = vi.hoisted(() => vi.fn());
const uploadProductMedia = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const readPlan = vi.hoisted(() => vi.fn());
const noop = () => undefined;

vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia,
  prepareMediaUploadFile,
  removeProductMedia,
  reorderProductMedia,
  uploadProductMedia,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan }, product: { getVariants } },
}));

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

const ORDER_FULL =
  "A lista de imagens mudou em outro lugar. Recarregamos a lista; confira a ordem e tente novamente.";
const ORDER_UNREAD =
  "A lista de imagens mudou em outro lugar. Confira a ordem e tente novamente.";
const GONE_FULL =
  "Este produto ou esta imagem não foi encontrado. Recarregamos a lista.";
const GONE_UNREAD = "Este produto ou esta imagem não foi encontrado.";
const LOAD_ERROR = "Não foi possível carregar as imagens";

const asset = (n: number) =>
  ({
    assetId: `0199c2d0-0000-7000-8000-0000000000${10 + n}`,
    byteSize: 300_000,
    contentType: "image/webp",
    createdAt: "2026-10-14T12:00:00.000Z",
    height: 800,
    position: n,
    variantIds: [],
    width: 1000,
  }) satisfies ProductMediaAssetReadModel;

const first = asset(0);
const second = asset(1);

beforeEach(() => {
  getVariants.mockReturnValue(new Promise(noop));
  readPlan.mockResolvedValue({
    limits: { goals: 1, images: 5, variants: 10 },
    state: "free",
    usage: { goals: 0, images: 5, variants: 0 },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  URL.createObjectURL = urlOriginals.createObjectURL;
  URL.revokeObjectURL = urlOriginals.revokeObjectURL;
  for (const mock of [
    listProductMedia,
    removeProductMedia,
    reorderProductMedia,
    prepareMediaUploadFile,
    uploadProductMedia,
    getVariants,
    readPlan,
  ]) {
    mock.mockReset();
  }
});

function drawPanel() {
  getVariants.mockResolvedValue({
    configured: false,
    options: [],
    productId: "p1",
    productVersion: 1,
    variants: [],
  });
  render(
    <StaticOrganizationProvider
      billingSelfService
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductMediaPanel
        organizationId="o1"
        product={{ id: "p1", name: "Camiseta" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

const actionOf = (image: ProductMediaAssetReadModel, action: string) =>
  document.querySelector<HTMLButtonElement>(
    `[data-asset-id="${image.assetId}"] [data-media-action="${action}"]`
  );

async function actionButton(
  image: ProductMediaAssetReadModel,
  action: string
): Promise<HTMLButtonElement> {
  return await waitFor(() => {
    const button = actionOf(image, action);
    expect(button).not.toBeNull();
    return button as HTMLButtonElement;
  });
}

function http(code: string, status: number, limit?: string) {
  return new MediaUploadHttpError(code, status, undefined, limit);
}

async function removeFirstImage() {
  await userEvent.click(await actionButton(first, "menu"));
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Remover imagem 1" })
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Remover imagem" })
  );
}

async function prepareImageToSend() {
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
  drawPanel();
  await screen.findByText("Imagem 1 de 2");
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  fireEvent.change(input as HTMLInputElement, {
    target: {
      files: [new File(["x"], "foto.webp", { type: "image/webp" })],
    },
  });
  const send = (await screen.findByRole("button", {
    name: "Enviar imagem",
  })) as HTMLButtonElement;
  await waitFor(() => expect(send.disabled).toBe(false));
  return send;
}

describe("a recusa cuja releitura da lista falhou", () => {
  it("ordem recusada: fica a frase curta, sem dizer que a lista foi recarregada", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockRejectedValue(new Error("leitura falhou"));
    reorderProductMedia.mockRejectedValue(http("invalid_media_order", 409));
    drawPanel();
    fireEvent.click(await actionButton(first, "moveLater"));

    await screen.findByText(ORDER_UNREAD);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(document.body.textContent).not.toContain("Recarregamos")
    );
    expect(document.body.textContent).not.toContain(LOAD_ERROR);
    expect(screen.getByText(ORDER_UNREAD)).toBeTruthy();
  });

  it("não encontrado na remoção: fica a frase curta", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockRejectedValue(new Error("leitura falhou"));
    removeProductMedia.mockRejectedValue(http("not_found", 404));
    drawPanel();
    await removeFirstImage();

    await screen.findByText(GONE_UNREAD);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(document.body.textContent).not.toContain("Recarregamos")
    );
    expect(document.body.textContent).not.toContain(LOAD_ERROR);
  });

  it("limite do plano no envio: o texto do limite e o caminho para o Pro continuam", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockRejectedValue(new Error("leitura falhou"));
    uploadProductMedia.mockRejectedValue(
      http("entitlement_limit_reached", 403, "images.active.max")
    );
    const send = await prepareImageToSend();
    fireEvent.click(send);

    await screen.findByText(STORE_IMAGES_LIMIT_REACHED);
    await screen.findByRole("link", { name: "Conhecer o Pro" });
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(document.body.textContent).not.toContain(LOAD_ERROR)
    );
    expect(screen.getByText(STORE_IMAGES_LIMIT_REACHED)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Conhecer o Pro" })).toBeTruthy();
  });

  it("limite de imagens do produto no envio: o texto desse limite continua", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockRejectedValue(new Error("leitura falhou"));
    uploadProductMedia.mockRejectedValue(
      http("entitlement_limit_reached", 403, "images.per_product.max")
    );
    const send = await prepareImageToSend();
    fireEvent.click(send);

    await screen.findByText(PRODUCT_IMAGES_LIMIT_REACHED);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(document.body.textContent).not.toContain(LOAD_ERROR)
    );
    expect(document.body.textContent).not.toContain("Recarregamos");
    expect(screen.getByText(PRODUCT_IMAGES_LIMIT_REACHED)).toBeTruthy();
  });
});

describe("a recusa cuja releitura da lista deu certo", () => {
  it("ordem recusada: a frase completa de hoje", async () => {
    listProductMedia.mockResolvedValue({ media: [first, second] });
    reorderProductMedia.mockRejectedValue(http("invalid_media_order", 409));
    drawPanel();
    fireEvent.click(await actionButton(first, "moveLater"));

    await screen.findByText(ORDER_FULL);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    expect(screen.getByText(ORDER_FULL)).toBeTruthy();
  });

  it("não encontrado na remoção: a frase completa de hoje", async () => {
    listProductMedia.mockResolvedValue({ media: [first, second] });
    removeProductMedia.mockRejectedValue(http("not_found", 404));
    drawPanel();
    await removeFirstImage();

    await screen.findByText(GONE_FULL);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    expect(screen.getByText(GONE_FULL)).toBeTruthy();
  });
});

describe("a releitura que falha depois de a pessoa começar outra ação", () => {
  it("não troca a mensagem da ação nova", async () => {
    let failReread: (cause: Error) => void = noop;
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          failReread = reject;
        })
      );
    reorderProductMedia
      .mockRejectedValueOnce(http("invalid_media_order", 409))
      .mockResolvedValueOnce({ media: [second, first] });
    drawPanel();
    fireEvent.click(await actionButton(first, "moveLater"));
    await screen.findByText(ORDER_FULL);

    fireEvent.click(await actionButton(first, "moveLater"));
    await screen.findByText("Imagem 1 movida para a posição 2.");
    failReread(new Error("leitura falhou"));
    await waitFor(() => expect(reorderProductMedia).toHaveBeenCalledTimes(2));

    expect(screen.getByText("Imagem 1 movida para a posição 2.")).toBeTruthy();
    expect(document.body.textContent).not.toContain(ORDER_UNREAD);
    expect(document.body.textContent).not.toContain(LOAD_ERROR);
  });

  it("com a nova ação ainda a caminho, a falha tardia não põe texto nenhum", async () => {
    let failReread: (cause: Error) => void = noop;
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          failReread = reject;
        })
      );
    reorderProductMedia
      .mockRejectedValueOnce(http("invalid_media_order", 409))
      .mockReturnValueOnce(new Promise(noop));
    drawPanel();
    fireEvent.click(await actionButton(first, "moveLater"));
    await screen.findByText(ORDER_FULL);

    fireEvent.click(await actionButton(first, "moveLater"));
    await waitFor(() => expect(reorderProductMedia).toHaveBeenCalledTimes(2));
    failReread(new Error("leitura falhou"));
    await waitFor(() =>
      expect(document.body.textContent).not.toContain(ORDER_FULL)
    );

    expect(document.body.textContent).not.toContain(ORDER_UNREAD);
    expect(document.body.textContent).not.toContain(LOAD_ERROR);
  });
});

describe("as frases curtas da recusa sem releitura", () => {
  it("são as completas sem o trecho que promete a lista recarregada", () => {
    for (const [code, status, full, unread] of [
      ["invalid_media_order", 409, ORDER_FULL, ORDER_UNREAD],
      ["not_found", 404, GONE_FULL, GONE_UNREAD],
    ] as const) {
      const error = http(code, status);
      expect(describeMediaFailure("reorder", error).message).toBe(full);
      expect(unreadRefusalMessage(error)).toBe(unread);
    }
  });

  it("as outras recusas não têm frase curta", () => {
    expect(
      unreadRefusalMessage(http("entitlement_limit_reached", 403))
    ).toBeNull();
    expect(unreadRefusalMessage(new Error("x"))).toBeNull();
  });
});
