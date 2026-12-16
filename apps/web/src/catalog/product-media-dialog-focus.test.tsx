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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductMediaPanel } from "./product-media-panel";

const listProductMedia = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const prepareMediaUploadFile = vi.hoisted(() => vi.fn());
const noop = () => undefined;

vi.mock("../lib/media-upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/media-upload")>()),
  listProductMedia,
  prepareMediaUploadFile,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { product: { getVariants } },
}));

const PICKER = { name: "Escolher imagem" };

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

class DecodedImage {
  naturalHeight = 800;
  naturalWidth = 1000;
  src = "";
  decode() {
    return Promise.resolve();
  }
}

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

beforeEach(() => {
  listProductMedia.mockResolvedValue({ media: [image] });
  getVariants.mockResolvedValue({
    configured: false,
    options: [],
    productId: "p1",
    productVersion: 1,
    variants: [],
  });
  vi.stubGlobal("Image", DecodedImage);
  URL.createObjectURL = () => "blob:foto";
  URL.revokeObjectURL = noop;
});

afterEach(() => {
  cleanup();
  URL.createObjectURL = urlOriginals.createObjectURL;
  URL.revokeObjectURL = urlOriginals.revokeObjectURL;
  vi.unstubAllGlobals();
  listProductMedia.mockReset();
  getVariants.mockReset();
  prepareMediaUploadFile.mockReset();
});

describe("Imagens do produto: o foco no contêiner do diálogo", () => {
  it("depois de preparar a foto com o foco no contêiner do diálogo, volta a Escolher imagem", async () => {
    let resolvePrepared: (file: File) => void = noop;
    prepareMediaUploadFile.mockImplementation(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      screen.getByRole("dialog").focus();
      return new Promise<File>((resolve) => {
        resolvePrepared = resolve;
      });
    });
    render(
      <StaticOrganizationProvider
        organization={{
          id: "o1",
          name: "Loja",
          role: "owner",
          timezone: "UTC",
        }}
      >
        <div aria-label="Imagens" role="dialog" tabIndex={-1}>
          <ProductMediaPanel
            organizationId="o1"
            product={{ id: "p1", name: "Camiseta" } as ProductReadModel}
          />
        </div>
      </StaticOrganizationProvider>
    );
    await screen.findByText("Imagem 1 de 1");
    const picker = screen.getByRole("button", PICKER) as HTMLButtonElement;
    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"]'
    ) as HTMLInputElement;
    act(() => picker.focus());
    fireEvent.change(input, {
      target: { files: [new File(["x"], "foto.webp", { type: "image/webp" })] },
    });
    await waitFor(() => expect(picker.disabled).toBe(true));
    expect(document.activeElement).toBe(screen.getByRole("dialog"));

    await act(async () =>
      resolvePrepared(new File(["x"], "foto.webp", { type: "image/webp" }))
    );

    await screen.findByRole("button", { name: "Enviar imagem" });
    await waitFor(() => expect(document.activeElement).toBe(picker));
  });
});
