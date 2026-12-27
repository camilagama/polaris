// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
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
import { MediaUploadHttpError } from "../lib/media-upload";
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
const SEND = { name: "Enviar imagem" };
const BLUE = { name: /Azul/ };
const GREEN = { name: /Verde/ };
const LEGEND = "Associar também às variantes";
const UNCONFIGURED_TEXT = /Configure as variantes do produto/;
const VARIANTS_ERROR = "Não foi possível carregar as variantes.";

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

const variant = (id: string, color: string) => ({
  id,
  isDefault: false,
  values: [{ optionName: "color", optionValueName: color }],
});

const blue = variant("v1", "Azul");
const green = variant("v2", "Verde");

const configured = (...variants: ReturnType<typeof variant>[]) => ({
  configured: true,
  options: [],
  productId: "p1",
  productVersion: 1,
  variants,
});

const unconfigured = {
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

function panel(version: number) {
  return (
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductMediaPanel
        organizationId="o1"
        product={{ id: "p1", name: "Camiseta", version } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

function pickFile() {
  const input = document.querySelector<HTMLInputElement>(
    'input[type="file"]'
  ) as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File(["x"], "foto.webp", { type: "image/webp" })] },
  });
  return screen.findByText("foto.webp");
}

const isChecked = (option: HTMLElement) =>
  option.getAttribute("aria-checked") === "true" ||
  (option as HTMLInputElement).checked === true;

async function send() {
  await act(() => {
    fireEvent.click(screen.getByRole("button", SEND));
    return Promise.resolve();
  });
}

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
  listProductMedia.mockResolvedValue({ media: [] });
  prepareMediaUploadFile.mockImplementation((file: File) =>
    Promise.resolve(file)
  );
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

describe("Imagens do produto: a releitura das variantes quando a versão muda", () => {
  it("mostra a associação criada com a aba aberta, tira a frase e mantém o arquivo escolhido", async () => {
    getVariants
      .mockResolvedValueOnce(unconfigured)
      .mockResolvedValueOnce(configured(blue));
    const { rerender } = render(panel(1));
    await screen.findByText(UNCONFIGURED_TEXT);
    await pickFile();

    rerender(panel(2));

    await screen.findByText(LEGEND);
    expect(screen.queryByText(UNCONFIGURED_TEXT)).toBeNull();
    expect(screen.getByRole("checkbox", BLUE)).toBeTruthy();
    expect(screen.getByText("foto.webp")).toBeTruthy();
  });

  it("lê uma vez por versão, não a cada desenho", async () => {
    getVariants.mockResolvedValue(configured(blue));
    const { rerender } = render(panel(1));
    await screen.findByText(LEGEND);

    rerender(panel(1));
    rerender(panel(1));
    expect(getVariants).toHaveBeenCalledTimes(1);

    await act(async () => rerender(panel(2)));
    await act(async () => rerender(panel(2)));
    expect(getVariants).toHaveBeenCalledTimes(2);
  });

  it("mantém a marcação na tela durante a releitura e depois dela", async () => {
    const user = userEvent.setup();
    const next = deferred<ReturnType<typeof configured>>();
    getVariants
      .mockResolvedValueOnce(configured(blue))
      .mockReturnValueOnce(next.promise);
    const { rerender } = render(panel(1));
    await user.click(await screen.findByRole("checkbox", BLUE));

    rerender(panel(2));
    await waitFor(() => expect(getVariants).toHaveBeenCalledTimes(2));
    expect(isChecked(screen.getByRole("checkbox", BLUE))).toBe(true);

    await act(async () => next.resolve(configured(blue, green)));
    expect(isChecked(screen.getByRole("checkbox", BLUE))).toBe(true);
    expect(isChecked(screen.getByRole("checkbox", GREEN))).toBe(false);
  });

  it("a variante marcada que deixou de existir sai da marcação e não vai no envio", async () => {
    const user = userEvent.setup();
    getVariants
      .mockResolvedValueOnce(configured(blue, green))
      .mockResolvedValueOnce(configured(blue))
      .mockResolvedValueOnce(configured(blue, green));
    // the first send is refused, so the file and the marks stay for the second one
    uploadProductMedia.mockRejectedValue(
      new MediaUploadHttpError("media_upload_failed", 400)
    );
    const { rerender } = render(panel(1));
    await user.click(await screen.findByRole("checkbox", BLUE));
    await user.click(screen.getByRole("checkbox", GREEN));
    await pickFile();
    // picking a file starts its marks over
    await user.click(screen.getByRole("checkbox", BLUE));
    await user.click(screen.getByRole("checkbox", GREEN));
    await send();

    await act(async () => rerender(panel(2)));
    expect(screen.queryByRole("checkbox", GREEN)).toBeNull();
    await send();

    const [before, after] = uploadProductMedia.mock.calls.map(([sent]) => sent);
    expect(before.variantIds).toEqual(["v1", "v2"]);
    expect(after.variantIds).toEqual(["v1"]);
    // another set of variants is another command
    expect(after.uploadCommandId).not.toBe(before.uploadCommandId);

    await act(async () => rerender(panel(3)));
    expect(isChecked(screen.getByRole("checkbox", GREEN))).toBe(false);
  });

  it("a resposta de uma leitura ultrapassada não troca a mais nova", async () => {
    const older = deferred<ReturnType<typeof configured>>();
    getVariants
      .mockResolvedValueOnce(unconfigured)
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(configured(blue, green));
    const { rerender } = render(panel(1));
    await screen.findByText(UNCONFIGURED_TEXT);

    rerender(panel(2));
    await waitFor(() => expect(getVariants).toHaveBeenCalledTimes(2));
    rerender(panel(3));
    await screen.findByRole("checkbox", GREEN);
    await act(async () => older.resolve(configured(blue)));

    expect(screen.getByRole("checkbox", GREEN)).toBeTruthy();
  });

  it("a releitura que falha mostra Tentar novamente e não a frase, nem durante a nova tentativa", async () => {
    const user = userEvent.setup();
    const answer = deferred<ReturnType<typeof configured>>();
    getVariants
      .mockResolvedValueOnce(unconfigured)
      .mockRejectedValueOnce(new Error("falha"))
      .mockReturnValueOnce(answer.promise);
    const { rerender } = render(panel(1));
    await screen.findByText(UNCONFIGURED_TEXT);
    await pickFile();

    rerender(panel(2));

    await screen.findByText(VARIANTS_ERROR);
    expect(screen.queryByText(UNCONFIGURED_TEXT)).toBeNull();
    expect(screen.getByText("foto.webp")).toBeTruthy();

    await user.click(screen.getByRole("button", RETRY));
    expect(screen.queryByText(UNCONFIGURED_TEXT)).toBeNull();

    await act(async () => answer.resolve(configured(blue)));
    await screen.findByText(LEGEND);
    expect(screen.getByText("foto.webp")).toBeTruthy();
  });

  it("a releitura que falha não tira as variantes marcadas nem o foco de quem está nelas", async () => {
    const user = userEvent.setup();
    getVariants
      .mockResolvedValueOnce(configured(blue))
      .mockRejectedValueOnce(new Error("falha"));
    const { rerender } = render(panel(1));
    await user.click(await screen.findByRole("checkbox", BLUE));
    const option = screen.getByRole("checkbox", BLUE);
    act(() => option.focus());

    rerender(panel(2));

    await screen.findByText(VARIANTS_ERROR);
    expect(screen.getByRole("button", RETRY)).toBeTruthy();
    expect(screen.getByRole("checkbox", BLUE)).toBe(option);
    expect(isChecked(option)).toBe(true);
    expect(document.activeElement).toBe(option);
  });

  it("uma releitura que dá certo tira o aviso da anterior e não perde a caixa do foco", async () => {
    getVariants
      .mockRejectedValueOnce(new Error("falha"))
      .mockResolvedValueOnce(configured(blue));
    const { rerender } = render(panel(1));
    await screen.findByText(VARIANTS_ERROR);
    const box = screen.getByRole("region", { name: "Variantes do produto" });
    act(() => box.focus());

    await act(async () => rerender(panel(2)));

    expect(screen.queryByText(VARIANTS_ERROR)).toBeNull();
    expect(screen.getByText(LEGEND)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Variantes do produto" })).toBe(
      box
    );
    expect(document.activeElement).toBe(box);
  });
});
