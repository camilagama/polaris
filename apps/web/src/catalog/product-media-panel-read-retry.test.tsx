// @vitest-environment happy-dom
import type {
  ProductMediaAssetReadModel,
  ProductReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { MediaUploadHttpError } from "../lib/media-upload";
import { ProductMediaPanel } from "./product-media-panel";

const listProductMedia = vi.hoisted(() => vi.fn());
const reorderProductMedia = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const readPlan = vi.hoisted(() => vi.fn());

vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia,
  reorderProductMedia,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan }, product: { getVariants } },
}));

const LOAD_ERROR = "Não foi possível carregar as imagens";
const ALL_WAITS_MS = 10_000;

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

const busy = () => new MediaUploadHttpError("media_list_failed", 503);

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  getVariants.mockReturnValue(new Promise(() => undefined));
  readPlan.mockResolvedValue({
    limits: { goals: 1, images: 5, variants: 10 },
    state: "free",
    usage: { goals: 0, images: 0, variants: 0 },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  for (const mock of [
    listProductMedia,
    reorderProductMedia,
    getVariants,
    readPlan,
  ]) {
    mock.mockReset();
  }
});

function drawPanel() {
  return render(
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

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const actionOf = (image: ProductMediaAssetReadModel, action: string) =>
  document.querySelector<HTMLButtonElement>(
    `[data-asset-id="${image.assetId}"] [data-media-action="${action}"]`
  );

describe("a lista de imagens do produto tenta de novo antes de mostrar erro", () => {
  it("a 1ª leitura falha de forma passageira, a 2ª responde: as imagens aparecem e nenhum erro aparece", async () => {
    listProductMedia
      .mockRejectedValueOnce(busy())
      .mockResolvedValue({ media: [first, second] });
    drawPanel();
    await pass(0);

    expect(listProductMedia).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain(LOAD_ERROR);

    await pass(2000);

    expect(listProductMedia).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Imagem 1 de 2")).toBeTruthy();
    expect(document.body.textContent).not.toContain(LOAD_ERROR);
  });

  it("sem resposta nenhuma na 1ª tentativa também repete", async () => {
    listProductMedia
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ media: [first] });
    drawPanel();
    await pass(2000);

    expect(listProductMedia).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Imagem 1 de 1")).toBeTruthy();
  });

  it("cada tentativa leva o signal da leitura", async () => {
    listProductMedia
      .mockRejectedValueOnce(busy())
      .mockResolvedValue({ media: [first] });
    drawPanel();
    await pass(2000);

    expect(listProductMedia).toHaveBeenCalledTimes(2);
    for (const [input] of listProductMedia.mock.calls) {
      expect(input).toMatchObject({
        organizationId: "o1",
        productId: "p1",
        signal: expect.any(AbortSignal),
      });
    }
  });

  it("três falhas passageiras: o erro de hoje depois de exatamente três chamadas", async () => {
    listProductMedia.mockRejectedValue(busy());
    drawPanel();
    await pass(ALL_WAITS_MS);

    expect(listProductMedia).toHaveBeenCalledTimes(3);
    expect(document.body.textContent).toContain(LOAD_ERROR);
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
  });

  it("um 4xx é a resposta do servidor: uma chamada só, o erro na hora", async () => {
    listProductMedia.mockRejectedValue(
      new MediaUploadHttpError("media_list_failed", 404)
    );
    drawPanel();
    await pass(ALL_WAITS_MS);

    expect(listProductMedia).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain(LOAD_ERROR);
  });

  it("sair da tela durante a espera: nenhuma chamada a mais", async () => {
    listProductMedia.mockRejectedValue(busy());
    const { unmount } = drawPanel();
    await pass(0);
    expect(listProductMedia).toHaveBeenCalledTimes(1);

    unmount();
    await pass(ALL_WAITS_MS);

    expect(listProductMedia).toHaveBeenCalledTimes(1);
  });

  it("outra leitura toma o lugar durante a espera: a antiga não chama de novo", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockRejectedValueOnce(busy())
      .mockResolvedValue({ media: [first, second] });
    reorderProductMedia.mockRejectedValue(
      new MediaUploadHttpError("invalid_media_order", 409)
    );
    drawPanel();
    await pass(0);
    expect(listProductMedia).toHaveBeenCalledTimes(1);

    fireEvent.click(actionOf(first, "moveLater") as HTMLButtonElement);
    await pass(0);
    expect(listProductMedia).toHaveBeenCalledTimes(2);

    fireEvent.click(actionOf(first, "moveLater") as HTMLButtonElement);
    await pass(0);
    expect(listProductMedia).toHaveBeenCalledTimes(3);

    await pass(ALL_WAITS_MS);
    expect(listProductMedia).toHaveBeenCalledTimes(3);
  });
});
