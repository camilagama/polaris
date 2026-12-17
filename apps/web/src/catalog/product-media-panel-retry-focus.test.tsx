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
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductMediaPanel } from "./product-media-panel";

const listProductMedia = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const prepareMediaUploadFile = vi.hoisted(() => vi.fn());
const uploadProductMedia = vi.hoisted(() => vi.fn());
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

const RETRY = { name: "Tentar novamente" };
const LIST_TITLE = { level: 3, name: "Imagens associadas" };
const VARIANTS_BOX = { name: "Variantes do produto" };
const VARIANTS_LEGEND = "Associar também às variantes";
const UNCONFIGURED_TEXT = /Configure as variantes do produto/;
const VARIANTS_ERROR = "Não foi possível carregar as variantes.";

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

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

const withVariants = {
  configured: true,
  options: [],
  productId: "p1",
  productVersion: 1,
  variants: [
    {
      id: "v1",
      isDefault: false,
      values: [{ optionName: "color", optionValueName: "Azul" }],
    },
  ],
};

const withoutVariants = {
  configured: false,
  options: [],
  productId: "p1",
  productVersion: 1,
  variants: [],
};

function deferred<T>() {
  let resolve: (value: T) => void = noop;
  let reject: (reason: unknown) => void = noop;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function panel(id: string) {
  return (
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductMediaPanel
        organizationId="o1"
        product={{ id, name: `Produto ${id}` } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  listProductMedia.mockResolvedValue({ media: [image] });
  getVariants.mockResolvedValue(withoutVariants);
});

afterEach(() => {
  cleanup();
  URL.createObjectURL = urlOriginals.createObjectURL;
  URL.revokeObjectURL = urlOriginals.revokeObjectURL;
  vi.unstubAllGlobals();
  for (const mock of [
    listProductMedia,
    getVariants,
    prepareMediaUploadFile,
    uploadProductMedia,
  ]) {
    mock.mockReset();
  }
});

describe("Imagens do produto: o foco depois de Tentar novamente da lista", () => {
  it("leva o foco ao título Imagens associadas e o deixa lá quando a lista aparece", async () => {
    const user = userEvent.setup();
    const answer = deferred<{ media: ProductMediaAssetReadModel[] }>();
    listProductMedia.mockReset();
    listProductMedia
      .mockRejectedValueOnce(new Error("falha"))
      .mockReturnValueOnce(answer.promise);
    render(panel("p1"));

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);

    const title = screen.getByRole("heading", LIST_TITLE);
    await waitFor(() => expect(document.activeElement).toBe(title));

    await act(async () => answer.resolve({ media: [image] }));
    await screen.findByText("Imagem 1 de 1");
    expect(document.activeElement).toBe(title);
  });

  it("não mexe no foco de quem já foi para outro campo", async () => {
    listProductMedia.mockReset();
    listProductMedia
      .mockRejectedValueOnce(new Error("falha"))
      .mockResolvedValueOnce({ media: [image] });
    render(panel("p1"));

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    const picker = document.querySelector<HTMLButtonElement>(
      "form button[type='button']"
    ) as HTMLButtonElement;
    act(() => picker.focus());
    act(() => retry.click());

    await screen.findByText("Imagem 1 de 1");
    expect(document.activeElement).toBe(picker);
  });
});

describe("Imagens do produto: a falha das variantes", () => {
  it("mostra o aviso com Tentar novamente e esconde a associação, sem avisar nada de produto sem variantes", async () => {
    getVariants.mockRejectedValue(new Error("falha"));
    render(panel("p1"));

    expect(await screen.findByText(VARIANTS_ERROR)).toBeTruthy();
    expect(screen.getByRole("button", RETRY)).toBeTruthy();
    expect(screen.queryByText(VARIANTS_LEGEND)).toBeNull();
    expect(screen.getByRole("region", VARIANTS_BOX)).toBeTruthy();
  });

  it("o toque lê só as variantes, leva o foco à caixa da área e, com a resposta, a associação volta", async () => {
    const user = userEvent.setup();
    const answer = deferred<typeof withVariants>();
    getVariants
      .mockRejectedValueOnce(new Error("falha"))
      .mockReturnValueOnce(answer.promise);
    render(panel("p1"));

    const retry = await screen.findByRole("button", RETRY);
    await screen.findByText("Imagem 1 de 1");
    act(() => retry.focus());
    await user.click(retry);

    const box = screen.getByRole("region", VARIANTS_BOX);
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(getVariants).toHaveBeenCalledTimes(2);
    expect(listProductMedia).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(VARIANTS_ERROR)).toBeNull();

    await act(async () => answer.resolve(withVariants));
    await screen.findByText(VARIANTS_LEGEND);
    expect(screen.getByRole("region", VARIANTS_BOX)).toBe(box);
    expect(document.activeElement).toBe(box);
    expect(screen.queryByRole("button", RETRY)).toBeNull();
  });

  it("a releitura que acha só a variante padrão diz que carregou, e o foco fica na caixa", async () => {
    const user = userEvent.setup();
    getVariants
      .mockRejectedValueOnce(new Error("falha"))
      .mockResolvedValueOnce({
        ...withVariants,
        variants: [{ id: "v0", isDefault: true, values: [] }],
      });
    render(panel("p1"));

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);

    await screen.findByText("Variantes carregadas.");
    expect(document.activeElement).toBe(
      screen.getByRole("region", VARIANTS_BOX)
    );
    expect(screen.queryByText(VARIANTS_LEGEND)).toBeNull();
  });

  it("a releitura que acha o produto sem variantes configuradas deixa o foco na caixa, sem a associação", async () => {
    const user = userEvent.setup();
    getVariants
      .mockRejectedValueOnce(new Error("falha"))
      .mockResolvedValueOnce(withoutVariants);
    render(panel("p1"));

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);

    await screen.findByText(UNCONFIGURED_TEXT);
    const box = screen.getByRole("region", VARIANTS_BOX);
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(getVariants).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(VARIANTS_LEGEND)).toBeNull();
    expect(screen.queryByRole("button", RETRY)).toBeNull();
  });

  it("a releitura que falha de novo mostra o aviso outra vez, com o botão funcionando", async () => {
    const user = userEvent.setup();
    getVariants
      .mockRejectedValueOnce(new Error("falha"))
      .mockRejectedValueOnce(new Error("falha"))
      .mockResolvedValueOnce(withVariants);
    render(panel("p1"));

    await user.click(await screen.findByRole("button", RETRY));
    await screen.findByText(VARIANTS_ERROR);
    await user.click(screen.getByRole("button", RETRY));

    await screen.findByText(VARIANTS_LEGEND);
    expect(getVariants).toHaveBeenCalledTimes(3);
  });

  it("o aviso de p1 não volta ao voltar para p1 com a leitura de p2 ainda no ar", async () => {
    getVariants
      .mockRejectedValueOnce(new Error("falha"))
      .mockReturnValueOnce(new Promise(noop))
      .mockReturnValueOnce(new Promise(noop));
    const { rerender } = render(panel("p1"));
    await screen.findByText(VARIANTS_ERROR);

    rerender(panel("p2"));
    rerender(panel("p1"));

    await waitFor(() => expect(getVariants).toHaveBeenCalledTimes(3));
    expect(screen.queryByText(VARIANTS_ERROR)).toBeNull();
    expect(screen.queryByRole("button", RETRY)).toBeNull();
  });

  it("não mexe no foco de quem já foi para outro campo", async () => {
    getVariants
      .mockRejectedValueOnce(new Error("falha"))
      .mockResolvedValueOnce(withVariants);
    render(panel("p1"));

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    const picker = document.querySelector<HTMLButtonElement>(
      "form button[type='button']"
    ) as HTMLButtonElement;
    act(() => picker.focus());
    act(() => retry.click());

    await screen.findByText(VARIANTS_LEGEND);
    expect(document.activeElement).toBe(picker);
  });

  it("a imagem ainda pode ser enviada ao produto com o aviso na tela", async () => {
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
    uploadProductMedia.mockResolvedValue({});
    getVariants.mockRejectedValue(new Error("falha"));
    render(panel("p1"));
    await screen.findByText(VARIANTS_ERROR);

    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"]'
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [new File(["x"], "foto.webp", { type: "image/webp" })],
      },
    });
    const send = await screen.findByRole("button", { name: "Enviar imagem" });
    await waitFor(() =>
      expect((send as HTMLButtonElement).disabled).toBe(false)
    );
    fireEvent.click(send);

    await screen.findByText("Imagem adicionada ao produto.");
    expect(uploadProductMedia).toHaveBeenCalledTimes(1);
    expect(uploadProductMedia.mock.calls[0]?.[0]).toMatchObject({
      productId: "p1",
      variantIds: [],
    });
    expect(screen.getByText(VARIANTS_ERROR)).toBeTruthy();
  });

  it("produto sem variantes não mostra aviso nem caixa", async () => {
    render(panel("p1"));

    await screen.findByText("Imagem 1 de 1");
    await screen.findByText(UNCONFIGURED_TEXT);
    expect(screen.queryByText(VARIANTS_ERROR)).toBeNull();
    expect(screen.queryByRole("region", VARIANTS_BOX)).toBeNull();
    expect(screen.queryByRole("button", RETRY)).toBeNull();
  });

  it("trocar de produto no meio da leitura não mostra o aviso do anterior", async () => {
    const first = deferred<typeof withVariants>();
    const second = deferred<typeof withVariants>();
    getVariants
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { rerender } = render(panel("p1"));
    await waitFor(() => expect(getVariants).toHaveBeenCalledTimes(1));

    rerender(panel("p2"));
    await waitFor(() => expect(getVariants).toHaveBeenCalledTimes(2));
    await act(async () => first.reject(new Error("falha")));
    expect(screen.queryByText(VARIANTS_ERROR)).toBeNull();

    await act(async () => second.resolve(withVariants));
    await screen.findByText(VARIANTS_LEGEND);
    expect(screen.queryByText(VARIANTS_ERROR)).toBeNull();
  });

  it("o aviso de um produto não fica na tela do produto seguinte", async () => {
    const next = deferred<typeof withVariants>();
    getVariants
      .mockRejectedValueOnce(new Error("falha"))
      .mockReturnValueOnce(next.promise);
    const { rerender } = render(panel("p1"));
    await screen.findByText(VARIANTS_ERROR);

    rerender(panel("p2"));

    await waitFor(() => expect(getVariants).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(VARIANTS_ERROR)).toBeNull();
    expect(screen.queryByRole("region", VARIANTS_BOX)).toBeNull();
  });
});
