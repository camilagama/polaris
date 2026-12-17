// @vitest-environment happy-dom
import type {
  ProductMediaAssetReadModel,
  ProductReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { MediaUploadHttpError } from "../lib/media-upload";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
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

const LIST_TITLE = { name: "Imagens associadas" };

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

function drawPanel({ inDialog = false } = {}) {
  const panel = (
    <ProductMediaPanel
      organizationId="o1"
      product={{ id: "p1", name: "Camiseta" } as ProductReadModel}
    />
  );
  render(
    <StaticOrganizationProvider
      billingSelfService
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      {inDialog ? (
        <div aria-label="Produto" role="dialog" tabIndex={-1}>
          {panel}
        </div>
      ) : (
        panel
      )}
    </StaticOrganizationProvider>
  );
}

const flushEffects = () => act(async () => undefined);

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

const http = (code: string, status: number) =>
  new MediaUploadHttpError(code, status);

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function chooseMenuItem(itemName: string, confirmName: string) {
  await userEvent.click(await actionButton(first, "menu"));
  await userEvent.click(
    await screen.findByRole("menuitem", { name: itemName })
  );
  await userEvent.click(
    await screen.findByRole("button", { name: confirmName })
  );
}

const removeFirstImage = () =>
  chooseMenuItem("Remover imagem 1", "Remover imagem");

const replaceFirstImage = () =>
  chooseMenuItem("Substituir imagem 1", "Remover e escolher outra");

const heading = () => screen.getByRole("heading", LIST_TITLE);

describe("remoção em dúvida: a releitura tira a imagem que tinha o foco", () => {
  it.each([
    ["remover", removeFirstImage],
    ["substituir", replaceFirstImage],
  ])("%s com 500: o foco vai ao título da lista", async (_name, runCommand) => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockResolvedValue({ media: [second] });
    removeProductMedia.mockRejectedValue(http("internal_error", 500));
    drawPanel();
    await runCommand();

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(actionOf(first, "menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(heading()));
    expect(screen.getByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(removeProductMedia).toHaveBeenCalledTimes(1);
    expect(listProductMedia).toHaveBeenCalledTimes(2);
  });

  it("a releitura ainda traz a imagem: o foco fica no menu dela", async () => {
    listProductMedia.mockResolvedValue({ media: [first, second] });
    removeProductMedia.mockRejectedValue(http("internal_error", 500));
    drawPanel();
    await removeFirstImage();

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    const menu = await actionButton(first, "menu");
    await waitFor(() => expect(document.activeElement).toBe(menu));
    expect(document.activeElement).not.toBe(heading());
  });

  it("quem foi a outro controle antes de a releitura chegar fica onde está", async () => {
    const reread = deferred<{ media: ProductMediaAssetReadModel[] }>();
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockReturnValueOnce(reread.promise);
    removeProductMedia.mockRejectedValue(http("internal_error", 500));
    drawPanel();
    await removeFirstImage();

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    const picker = screen.getByRole("button", { name: "Escolher imagem" });
    await userEvent.click(picker);
    expect(document.activeElement).toBe(picker);
    reread.resolve({ media: [second] });

    await waitFor(() => expect(actionOf(first, "menu")).toBeNull());
    await flushEffects();
    expect(document.activeElement).toBe(picker);
    expect(document.activeElement).not.toBe(heading());
  });

  it("a releitura que falha não muda nada: o foco fica no menu e a lista que estava", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockRejectedValue(new Error("leitura falhou"));
    removeProductMedia.mockRejectedValue(http("internal_error", 500));
    drawPanel();
    await removeFirstImage();

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    const menu = await actionButton(first, "menu");
    await waitFor(() => expect(document.activeElement).toBe(menu));
    expect(document.activeElement).not.toBe(heading());
  });
});

describe("remoção em dúvida dentro do diálogo do produto", () => {
  it("o diálogo recolheu o foco para si: o foco vai ao título da lista", async () => {
    const reread = deferred<{ media: ProductMediaAssetReadModel[] }>();
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockReturnValueOnce(reread.promise);
    removeProductMedia.mockRejectedValue(http("internal_error", 500));
    drawPanel({ inDialog: true });
    await removeFirstImage();

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    const dialog = screen.getByRole("dialog", { name: "Produto" });
    act(() => dialog.focus());
    expect(document.activeElement).toBe(dialog);
    reread.resolve({ media: [second] });

    await waitFor(() => expect(actionOf(first, "menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(heading()));
  });
});

describe("ordem em dúvida: a releitura tira a imagem que tinha o foco", () => {
  it("a imagem some da lista relida: o foco vai ao título da lista", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockResolvedValue({ media: [second] });
    reorderProductMedia.mockRejectedValue(http("internal_error", 500));
    drawPanel();
    await userEvent.click(await actionButton(first, "moveLater"));

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(actionOf(first, "menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(heading()));
    expect(reorderProductMedia).toHaveBeenCalledTimes(1);
  });

  it("a imagem continua na lista relida: o foco fica nos botões dela", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockResolvedValue({ media: [second, first] });
    reorderProductMedia.mockRejectedValue(http("internal_error", 500));
    drawPanel();
    await userEvent.click(await actionButton(first, "moveLater"));

    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(listProductMedia).toHaveBeenCalledTimes(2));
    const row = document.querySelector(`[data-asset-id="${first.assetId}"]`);
    await waitFor(() =>
      expect(row?.contains(document.activeElement)).toBe(true)
    );
    expect(
      within(document.body).queryByText(CHANGE_FAULT_UNKNOWN)
    ).toBeTruthy();
  });
});
