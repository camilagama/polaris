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
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { replacementPendingText } from "./media-commands-model";
import { ProductMediaPanel } from "./product-media-panel";

const listProductMedia = vi.hoisted(() => vi.fn());
const removeProductMedia = vi.hoisted(() => vi.fn());
const reorderProductMedia = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const readPlan = vi.hoisted(() => vi.fn());

vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia,
  removeProductMedia,
  reorderProductMedia,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan }, product: { getVariants } },
}));

const DOUBT_STATUSES = [500, 502, 503, 504] as const;
const NOT_REMOVED = "Não foi possível remover a imagem. Tente novamente.";
const NOT_REORDERED =
  "Não foi possível mudar a ordem das imagens. Tente novamente.";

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
  getVariants.mockResolvedValue({
    configured: false,
    options: [],
    productId: "p1",
    productVersion: 1,
    variants: [],
  });
  readPlan.mockResolvedValue({
    limits: { goals: 1, images: 5, variants: 10 },
    state: "free",
    usage: { goals: 0, images: 5, variants: 0 },
  });
});

afterEach(() => {
  cleanup();
  for (const mock of [
    listProductMedia,
    removeProductMedia,
    reorderProductMedia,
    getVariants,
    readPlan,
  ]) {
    mock.mockReset();
  }
});

function drawPanel() {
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

function http(code: string, status: number) {
  return new MediaUploadHttpError(code, status);
}

async function chooseMenuItem(itemName: string, confirmName: string) {
  await userEvent.click(await actionButton(first, "menu"));
  await userEvent.click(
    await screen.findByRole("menuitem", { name: itemName })
  );
  fireEvent.click(await screen.findByRole("button", { name: confirmName }));
}

const removeFirstImage = () =>
  chooseMenuItem("Remover imagem 1", "Remover imagem");

const replaceFirstImage = () =>
  chooseMenuItem("Substituir imagem 1", "Remover e escolher outra");

describe("remover com erro do servidor sem código conhecido", () => {
  it.each(DOUBT_STATUSES)(
    "%i: diz que não deu para confirmar, escreve uma vez e relê a lista uma vez",
    async (status) => {
      listProductMedia
        .mockResolvedValueOnce({ media: [first, second] })
        .mockResolvedValue({ media: [second] });
      removeProductMedia.mockRejectedValue(http("internal_error", status));
      drawPanel();
      await removeFirstImage();

      await screen.findByText(CHANGE_FAULT_UNKNOWN);
      await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(actionOf(first, "menu")).toBeNull());
      expect(screen.getByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
      expect(document.body.textContent).not.toContain(NOT_REMOVED);
      expect(removeProductMedia).toHaveBeenCalledTimes(1);
      expect(listProductMedia).toHaveBeenCalledTimes(2);
    }
  );

  it("a imagem que o servidor já removeu some da lista relida", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockResolvedValue({ media: [second] });
    removeProductMedia.mockRejectedValue(http("internal_error", 504));
    drawPanel();
    expect(await actionButton(first, "menu")).toBeTruthy();
    await removeFirstImage();

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(actionOf(first, "menu")).toBeNull());
    expect(actionOf(second, "menu")).not.toBeNull();
  });

  it("a releitura que falha deixa a mesma frase e a lista que estava", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockRejectedValue(new Error("leitura falhou"));
    removeProductMedia.mockRejectedValue(http("internal_error", 502));
    drawPanel();
    await removeFirstImage();

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(actionOf(first, "menu")).not.toBeNull());
    expect(screen.getByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(document.body.textContent).not.toContain("Recarregamos");
    expect(document.body.textContent).not.toContain(
      "Não foi possível carregar as imagens"
    );
  });

  it("4xx sem código: a frase e a leitura de hoje", async () => {
    listProductMedia.mockResolvedValue({ media: [first, second] });
    removeProductMedia.mockRejectedValue(http("outro", 400));
    drawPanel();
    await removeFirstImage();

    await screen.findByText(NOT_REMOVED);
    expect(document.body.textContent).not.toContain(CHANGE_FAULT_UNKNOWN);
    expect(listProductMedia).toHaveBeenCalledTimes(1);
  });

  it("5xx com código que já tem frase: a frase de hoje, sem releitura", async () => {
    listProductMedia.mockResolvedValue({ media: [first, second] });
    removeProductMedia.mockRejectedValue(
      http("media_processing_unavailable", 503)
    );
    drawPanel();
    await removeFirstImage();

    await screen.findByText(
      "O processamento de imagens está indisponível. Tente novamente."
    );
    expect(document.body.textContent).not.toContain(CHANGE_FAULT_UNKNOWN);
    expect(listProductMedia).toHaveBeenCalledTimes(1);
  });
});

describe("mudar a ordem com erro do servidor sem código conhecido", () => {
  it.each(DOUBT_STATUSES)(
    "%i: diz que não deu para confirmar, escreve uma vez e relê a lista uma vez",
    async (status) => {
      listProductMedia
        .mockResolvedValueOnce({ media: [first, second] })
        .mockResolvedValue({ media: [second, first] });
      reorderProductMedia.mockRejectedValue(http("internal_error", status));
      drawPanel();
      fireEvent.click(await actionButton(first, "moveLater"));

      await screen.findByText(CHANGE_FAULT_UNKNOWN);
      await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
      expect(screen.getByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
      expect(document.body.textContent).not.toContain(NOT_REORDERED);
      expect(reorderProductMedia).toHaveBeenCalledTimes(1);
      expect(listProductMedia).toHaveBeenCalledTimes(2);
    }
  );

  it("a releitura que falha deixa a mesma frase", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockRejectedValue(new Error("leitura falhou"));
    reorderProductMedia.mockRejectedValue(http("internal_error", 503));
    drawPanel();
    fireEvent.click(await actionButton(first, "moveLater"));

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    expect(screen.getByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(document.body.textContent).not.toContain("Recarregamos");
  });
});

describe("substituir com a remoção em dúvida", () => {
  it("não abre a escolha do arquivo novo como se a remoção tivesse dado certo", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockResolvedValue({ media: [second] });
    removeProductMedia.mockRejectedValue(http("internal_error", 500));
    drawPanel();
    await replaceFirstImage();

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(actionOf(first, "menu")).toBeNull());
    expect(document.body.textContent).not.toContain(replacementPendingText);
    expect(removeProductMedia).toHaveBeenCalledTimes(1);
  });
});

describe("nada é reenviado sozinho", () => {
  it("depois da dúvida, a remoção e a ordem não são chamadas de novo", async () => {
    listProductMedia.mockResolvedValue({ media: [first, second] });
    removeProductMedia.mockRejectedValue(http("internal_error", 500));
    reorderProductMedia.mockRejectedValue(http("internal_error", 500));
    drawPanel();
    fireEvent.click(await actionButton(first, "moveLater"));
    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(actionOf(first, "moveLater")).not.toBeNull());

    expect(reorderProductMedia).toHaveBeenCalledTimes(1);
  });
});
