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
const removeProductMedia = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const prepareMediaUploadFile = vi.hoisted(() => vi.fn());
const noop = () => undefined;

vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia,
  prepareMediaUploadFile,
  removeProductMedia,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { getVariants } },
}));

const PICKER = { name: "Escolher imagem" };
const ABANDON = { name: "Desistir da substituição" };
const LIST_TITLE = { level: 3, name: "Imagens associadas" };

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

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};
const scrollOriginal = Element.prototype.scrollIntoView;
const scrollSpy = vi.fn();

class DecodedImage {
  naturalHeight = 800;
  naturalWidth = 1000;
  src = "";
  decode() {
    return Promise.resolve();
  }
}

function deferred<T>() {
  let resolve: (value: T) => void = noop;
  let reject: (reason: unknown) => void = noop;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function drawPanel() {
  return render(
    <StaticOrganizationProvider
      organization={{ id: "o1", name: "Loja", role: "owner", timezone: "UTC" }}
    >
      <ProductMediaPanel
        organizationId="o1"
        product={{ id: "p1", name: "Camiseta" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
}

function pickFile() {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  fireEvent.change(input as HTMLInputElement, {
    target: { files: [new File(["x"], "foto.webp", { type: "image/webp" })] },
  });
}

/**
 * The browser drops the focus of a button that turns off while a photo is prepared; happy-dom keeps it on a disabled
 * button, so the preparation lets go of the focus before React turns the button off, as the browser does.
 */
function preparingAnswer(release = true) {
  const answer = deferred<File>();
  prepareMediaUploadFile.mockImplementation(() => {
    if (release) {
      (document.activeElement as HTMLElement | null)?.blur();
    }
    return answer.promise;
  });
  return answer;
}

async function startPreparing(release = true) {
  const answer = preparingAnswer(release);
  drawPanel();
  await screen.findByText("Imagem 1 de 1");
  const picker = screen.getByRole("button", PICKER) as HTMLButtonElement;
  act(() => picker.focus());
  pickFile();
  await waitFor(() => expect(picker.disabled).toBe(true));
  expect(document.activeElement).toBe(release ? document.body : picker);
  return { answer, picker };
}

async function startReplacement() {
  drawPanel();
  await screen.findByText("Imagem 1 de 1");
  await userEvent.click(
    screen.getByRole("button", { name: "Mais ações para a imagem 1" })
  );
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Substituir imagem 1" })
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Remover e escolher outra" })
  );
  const abandon = await screen.findByRole("button", ABANDON);
  const picker = screen.getByRole("button", PICKER) as HTMLButtonElement;
  await waitFor(() => expect(document.activeElement).toBe(picker));
  scrollSpy.mockClear();
  return { abandon, picker };
}

beforeEach(() => {
  listProductMedia.mockResolvedValue({ media: [image] });
  getVariants.mockResolvedValue({
    configured: false,
    options: [],
    productId: "p1",
    productVersion: 1,
    variants: [],
  });
  removeProductMedia.mockResolvedValue({ removed: true });
  vi.stubGlobal("Image", DecodedImage);
  URL.createObjectURL = () => "blob:foto";
  URL.revokeObjectURL = noop;
  Element.prototype.scrollIntoView = scrollSpy;
});

afterEach(() => {
  cleanup();
  URL.createObjectURL = urlOriginals.createObjectURL;
  URL.revokeObjectURL = urlOriginals.revokeObjectURL;
  Element.prototype.scrollIntoView = scrollOriginal;
  vi.unstubAllGlobals();
  scrollSpy.mockReset();
  for (const mock of [
    listProductMedia,
    removeProductMedia,
    getVariants,
    prepareMediaUploadFile,
  ]) {
    mock.mockReset();
  }
});

describe("Imagens do produto: o foco no fim do preparo da foto", () => {
  it("foto preparada: o foco volta a Escolher imagem, sem rolagem", async () => {
    const { answer, picker } = await startPreparing();
    const focus = vi.spyOn(picker, "focus");

    await act(async () =>
      answer.resolve(new File(["x"], "foto.webp", { type: "image/webp" }))
    );

    await screen.findByRole("button", { name: "Enviar imagem" });
    await waitFor(() => expect(document.activeElement).toBe(picker));
    expect(scrollSpy).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("o botão desligado que ainda guarda o foco o recebe de volta, sem rolagem", async () => {
    const { answer, picker } = await startPreparing(false);
    const focus = vi.spyOn(picker, "focus");

    await act(async () => answer.reject(new Error("falha")));

    await waitFor(() => expect(picker.disabled).toBe(false));
    await waitFor(() =>
      expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    );
    expect(document.activeElement).toBe(picker);
  });

  it("foto recusada: o foco volta a Escolher imagem, sem rolagem", async () => {
    const { answer, picker } = await startPreparing();

    await act(async () => answer.reject(new Error("falha")));

    await waitFor(() => expect(picker.disabled).toBe(false));
    await waitFor(() => expect(document.activeElement).toBe(picker));
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it("quem foi a outro controle durante o preparo fica lá", async () => {
    const { answer, picker } = await startPreparing();
    const title = screen.getByRole("heading", LIST_TITLE);
    act(() => title.focus());

    await act(async () =>
      answer.resolve(new File(["x"], "foto.webp", { type: "image/webp" }))
    );

    await waitFor(() => expect(picker.disabled).toBe(false));
    expect(document.activeElement).toBe(title);
  });

  it("arquivo recusado com o foco em outro controle deixa o foco lá", async () => {
    const { answer, picker } = await startPreparing();
    const title = screen.getByRole("heading", LIST_TITLE);
    act(() => title.focus());

    await act(async () => answer.reject(new Error("falha")));

    await waitFor(() => expect(picker.disabled).toBe(false));
    expect(document.activeElement).toBe(title);
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});

describe("Imagens do produto: o foco ao desistir da substituição", () => {
  it("sem preparo: o foco vai a Escolher imagem, sem rolagem", async () => {
    const { abandon, picker } = await startReplacement();
    act(() => abandon.focus());

    fireEvent.click(abandon);

    await waitFor(() =>
      expect(screen.queryByRole("button", ABANDON)).toBeNull()
    );
    await waitFor(() => expect(document.activeElement).toBe(picker));
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it("com o preparo em andamento: o foco vai a Escolher imagem, sem rolagem", async () => {
    const answer = preparingAnswer();
    const { abandon, picker } = await startReplacement();
    pickFile();
    await waitFor(() => expect(picker.disabled).toBe(true));
    act(() => abandon.focus());

    fireEvent.click(abandon);

    await waitFor(() => expect(picker.disabled).toBe(false));
    await waitFor(() => expect(document.activeElement).toBe(picker));
    expect(scrollSpy).not.toHaveBeenCalled();

    await act(async () =>
      answer.resolve(new File(["x"], "foto.webp", { type: "image/webp" }))
    );
    expect(document.activeElement).toBe(picker);
    expect(screen.getByText("Nenhuma imagem escolhida")).toBeTruthy();
  });
});
