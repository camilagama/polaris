// @vitest-environment happy-dom
import type {
  ProductMediaAssetReadModel,
  ProductReadModel,
} from "@polaris/contracts";
import { InvalidMediaCropError } from "@polaris/domain/catalog/media";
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
import {
  announceLegalAcceptance,
  isLegalAcceptanceRequired,
} from "../lib/legal-acceptance";
import { MediaUploadHttpError } from "../lib/media-upload";
import {
  PRODUCT_IMAGES_LIMIT_REACHED,
  replacementDoneText,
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
const USING_18 = /Você usa 18 de 20 imagens/;
const USING_19 = /Você usa 19 de 20 imagens/;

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

function planUsing(images: number) {
  return {
    limits: { goals: 1, images: 20, variants: 10 },
    state: "free",
    usage: { goals: 0, images, variants: 0 },
  };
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
  prepareMediaUploadFile.mockImplementation((file: File) =>
    Promise.resolve(file)
  );
  listProductMedia.mockResolvedValue({ media: [existing] });
  uploadProductMedia.mockResolvedValue({});
  getVariants.mockResolvedValue({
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
  });
  readPlan.mockResolvedValue(planUsing(1));
});

afterEach(() => {
  cleanup();
  announceLegalAcceptance();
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

async function openPanel(organizationId = "o1") {
  render(
    <StaticOrganizationProvider
      billingSelfService
      organization={{
        id: organizationId,
        name: "Loja",
        role: "owner",
        timezone: "UTC",
      }}
    >
      <ProductMediaPanel
        organizationId={organizationId}
        product={{ id: "p1", name: "Camiseta" } as ProductReadModel}
      />
    </StaticOrganizationProvider>
  );
  await screen.findByText("Imagem 1 de 1");
}

function pickPhoto(name: string) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  fireEvent.change(input as HTMLInputElement, {
    target: { files: [new File(["x"], name, { type: "image/webp" })] },
  });
}

async function readyToSend(): Promise<HTMLButtonElement> {
  return await waitFor(() => {
    const button = screen.getByRole<HTMLButtonElement>("button", {
      name: "Enviar imagem",
    });
    expect(button.getAttribute("aria-disabled")).toBeNull();
    expect(button.disabled).toBe(false);
    return button;
  });
}

async function sendPhoto() {
  fireEvent.click(await readyToSend());
}

const blue = () => screen.findByRole("checkbox", { name: "Azul" });

/** A tap on the words of the option, checked by what the box shows afterwards. */
async function tapBlue(marked: boolean) {
  await blue();
  await userEvent.click(screen.getByText("Azul"));
  expect((await blue()).getAttribute("aria-checked")).toBe(String(marked));
}

function sent(call: number) {
  return uploadProductMedia.mock.calls[call]?.[0] as {
    uploadCommandId: string;
    variantIds: string[];
  };
}

async function askToReplaceTheImage() {
  const menu = document.querySelector<HTMLButtonElement>(
    '[data-media-action="menu"]'
  );
  await userEvent.click(menu as HTMLButtonElement);
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Substituir imagem 1" })
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Remover e escolher outra" })
  );
  await screen.findByRole("button", { name: "Desistir da substituição" });
}

describe("o que vai no envio de uma imagem", () => {
  it("a variante desmarcada não vai junto", async () => {
    await openPanel();
    pickPhoto("foto.webp");
    await readyToSend();
    await tapBlue(true);
    await tapBlue(false);

    await sendPhoto();

    await waitFor(() => expect(uploadProductMedia).toHaveBeenCalledTimes(1));
    expect(sent(0).variantIds).toEqual([]);
  });

  it("uma foto nova começa sem as variantes marcadas na anterior", async () => {
    await openPanel();
    pickPhoto("foto.webp");
    await readyToSend();
    await tapBlue(true);
    pickPhoto("outra.webp");
    await sendPhoto();

    await waitFor(() => expect(uploadProductMedia).toHaveBeenCalledTimes(1));
    expect(sent(0).variantIds).toEqual([]);
  });

  it("tentar de novo depois da falha repete o mesmo comando, sem duplicar a imagem", async () => {
    uploadProductMedia.mockRejectedValueOnce(new Error("rede caiu"));
    await openPanel();
    pickPhoto("foto.webp");

    await sendPhoto();
    await screen.findByRole("alert");
    await sendPhoto();

    await waitFor(() => expect(uploadProductMedia).toHaveBeenCalledTimes(2));
    expect(sent(1).uploadCommandId).toBe(sent(0).uploadCommandId);
  });
});

describe("o que a aba Imagens diz sobre o envio", () => {
  it("recorte recusado: diz que a área não é válida", async () => {
    uploadProductMedia.mockRejectedValue(new InvalidMediaCropError());
    await openPanel();
    pickPhoto("foto.webp");

    await sendPhoto();

    expect((await screen.findByRole("alert")).textContent).toContain(
      "A área de recorte não é válida. Selecione uma área maior."
    );
  });

  it("limite de imagens do produto: oferece o caminho para o Pro", async () => {
    uploadProductMedia.mockRejectedValue(
      new MediaUploadHttpError(
        "entitlement_limit_reached",
        403,
        undefined,
        "images.per_product.max"
      )
    );
    await openPanel();
    pickPhoto("foto.webp");

    await sendPhoto();

    await screen.findByText(PRODUCT_IMAGES_LIMIT_REACHED);
    expect(
      await screen.findByRole("link", { name: "Conhecer o Pro" })
    ).toBeTruthy();
  });

  it("imagem aceita: o aviso de limite perto passa a contar a imagem nova", async () => {
    readPlan
      .mockResolvedValueOnce(planUsing(18))
      .mockResolvedValue(planUsing(19));
    await openPanel("o-uso");
    await screen.findByText(USING_18);
    pickPhoto("foto.webp");

    await sendPhoto();

    expect(await screen.findByText(USING_19)).toBeTruthy();
  });

  it("aceite dos termos pendente numa mudança de ordem: o app passa a pedir o aceite", async () => {
    listProductMedia.mockResolvedValue({
      media: [
        existing,
        {
          ...existing,
          assetId: "0199c2d0-0000-7000-8000-000000000011",
          position: 1,
        },
      ],
    });
    reorderProductMedia.mockRejectedValue(
      new MediaUploadHttpError("legal_acceptance_required", 403)
    );
    render(
      <StaticOrganizationProvider
        organization={{
          id: "o1",
          name: "Loja",
          role: "owner",
          timezone: "UTC",
        }}
      >
        <ProductMediaPanel
          organizationId="o1"
          product={{ id: "p1", name: "Camiseta" } as ProductReadModel}
        />
      </StaticOrganizationProvider>
    );
    await screen.findByText("Imagem 1 de 2");
    expect(isLegalAcceptanceRequired()).toBe(false);

    fireEvent.click(
      document.querySelector<HTMLButtonElement>(
        '[data-media-action="moveLater"]'
      ) as HTMLButtonElement
    );

    await waitFor(() => expect(isLegalAcceptanceRequired()).toBe(true));
  });
});

describe("a substituição de uma imagem", () => {
  it("durante o envio da nova não dá para desistir; aceita, diz que a imagem foi substituída", async () => {
    removeProductMedia.mockResolvedValue({ removed: true });
    let accept: () => void = noop;
    uploadProductMedia.mockReturnValue(
      new Promise<void>((resolve) => {
        accept = resolve;
      })
    );
    await openPanel();
    await askToReplaceTheImage();
    pickPhoto("nova.webp");

    await sendPhoto();

    await screen.findByRole("button", { name: "Processando…" });
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Desistir da substituição",
      }).disabled
    ).toBe(true);
    accept();
    expect(await screen.findByText(replacementDoneText)).toBeTruthy();
  });
});
