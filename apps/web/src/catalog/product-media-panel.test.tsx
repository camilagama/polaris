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
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { MediaUploadHttpError } from "../lib/media-upload";
import { UnsentWorkScope, useUnsentWorkScope } from "../lib/unsent-work";
import { STORE_IMAGES_LIMIT_REACHED } from "./media-commands-model";
import { ProductMediaPanel } from "./product-media-panel";
import { editNotice } from "./products-page-parts";

const listProductMedia = vi.hoisted(() => vi.fn());
const removeProductMedia = vi.hoisted(() => vi.fn());
const reorderProductMedia = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const prepareMediaUploadFile = vi.hoisted(() => vi.fn());
const uploadProductMedia = vi.hoisted(() => vi.fn());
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
  orpcClient: { product: { getVariants } },
}));

beforeEach(() => {
  getVariants.mockReturnValue(new Promise(noop));
});

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

afterEach(() => {
  cleanup();
  dropFocusObserver?.disconnect();
  dropFocusObserver = null;
  focusDrops = 0;
  vi.unstubAllGlobals();
  URL.createObjectURL = urlOriginals.createObjectURL;
  URL.revokeObjectURL = urlOriginals.revokeObjectURL;
  listProductMedia.mockReset();
  removeProductMedia.mockReset();
  reorderProductMedia.mockReset();
  prepareMediaUploadFile.mockReset();
  uploadProductMedia.mockReset();
  getVariants.mockReset();
});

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

// The observer answers in the microtask after React's commit, ahead of the passive effects that commit left pending. `act` would flush them first, so the act environment is off while waiting.
async function tapAsSoonAsDrawn(find: () => HTMLButtonElement | null) {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const before = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    await new Promise<void>((done) => {
      const observer = new MutationObserver(() => {
        const button = find();
        if (button) {
          observer.disconnect();
          button.focus();
          button.click();
          done();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
  } finally {
    env.IS_REACT_ACT_ENVIRONMENT = before;
  }
}

describe("a espera das imagens do produto", () => {
  it("guarda a linha de uma imagem no esqueleto escondido e diz a frase só ao leitor de tela, num status", () => {
    listProductMedia.mockReturnValue(new Promise(() => undefined));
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
    const phrase = screen.getByText("Carregando imagens…");
    const status = phrase.closest("[role='status']") as HTMLElement;
    expect(phrase.className).toBe("sr-only");
    expect(status.textContent).toBe("Carregando imagens…");
    const row = status.querySelector('[data-slot="image-row-skeleton"]');
    expect(row).not.toBeNull();
    expect(row?.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    for (const bar of status.querySelectorAll('[data-slot="skeleton"]')) {
      expect(bar.getAttribute("aria-hidden")).toBe("true");
    }
  });
});

describe("a frase de espera longa das imagens", () => {
  const PHRASE = "Demorando mais que o normal…";

  function renderPanel() {
    return render(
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
  }

  function reservedLine(status: HTMLElement) {
    const line = status.querySelector(":scope > p");
    expect(line).not.toBeNull();
    return line as HTMLElement;
  }

  it("reserva a linha vazia, sem papel próprio, e só diz a frase depois de 3 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      listProductMedia.mockReturnValue(new Promise(() => undefined));
      renderPanel();
      const status = screen
        .getByText("Carregando imagens…")
        .closest("[role='status']") as HTMLElement;
      const line = reservedLine(status);
      expect(line.className).toContain("min-h-4.5");
      expect(line.className).toContain("text-support");
      expect(line.textContent).toBe("");
      expect(status.textContent).toBe("Carregando imagens…");

      await act(() => vi.advanceTimersByTimeAsync(2999));
      expect(line.textContent).toBe("");

      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(line.textContent).toBe(PHRASE);
      expect(within(status).getByText("Carregando imagens…").className).toBe(
        "sr-only"
      );
      expect(within(line).queryByRole("status")).toBeNull();
      expect(status.querySelectorAll("[role='status']")).toHaveLength(0);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("tira a frase quando a leitura termina com sucesso", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let resolve: (value: unknown) => void = noop;
      listProductMedia.mockReturnValue(
        new Promise((done) => {
          resolve = done;
        })
      );
      renderPanel();
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByText(PHRASE)).not.toBeNull();

      await act(async () => {
        resolve({ media: [first] });
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(screen.queryByText(PHRASE)).toBeNull();
      expect(screen.queryByText("Carregando imagens…")).toBeNull();
      expect(
        document.querySelector(`[data-asset-id="${first.assetId}"]`)
      ).not.toBeNull();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("tira a frase quando a leitura falha, e o aviso de erro de leitura fica", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let reject: (reason: unknown) => void = noop;
      listProductMedia.mockReturnValue(
        new Promise((_, fail) => {
          reject = fail;
        })
      );
      renderPanel();
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.getByText(PHRASE)).not.toBeNull();

      await act(async () => {
        reject(new Error("recusada"));
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(screen.queryByText(PHRASE)).toBeNull();
      expect(
        screen.getByRole("button", { name: "Tentar novamente" })
      ).not.toBeNull();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });
});

describe("o foco depois de um comando das imagens", () => {
  it("mover: o foco segue no botão da imagem que andou, no que ainda está ligado", async () => {
    listProductMedia.mockResolvedValue({ media: [first, second] });
    reorderProductMedia.mockResolvedValue({ media: [second, first] });
    drawPanel();
    const later = await waitFor(() => {
      const button = actionOf(first, "moveLater");
      expect(button).not.toBeNull();
      return button as HTMLButtonElement;
    });
    later.focus();
    fireEvent.click(later);
    await screen.findByText("Imagem 1 movida para a posição 2.");
    await waitFor(() => {
      const target = actionOf(first, "moveEarlier");
      expect(target).not.toBeNull();
      expect(document.activeElement).toBe(target);
    });
  });

  it("mover: um toque dado assim que a lista aparece, antes dos efeitos dela, não perde o foco", async () => {
    listProductMedia.mockResolvedValue({ media: [first, second] });
    reorderProductMedia.mockResolvedValue({ media: [second, first] });
    drawPanel();
    await tapAsSoonAsDrawn(() => actionOf(first, "moveLater"));
    await screen.findByText("Imagem 1 movida para a posição 2.");
    await waitFor(() => {
      const target = actionOf(first, "moveEarlier");
      expect(target).not.toBeNull();
      expect(document.activeElement).toBe(target);
    });
  });

  it("remover: o foco vai ao título da lista, não ao aviso", async () => {
    listProductMedia
      .mockResolvedValueOnce({ media: [first, second] })
      .mockResolvedValue({ media: [second] });
    removeProductMedia.mockResolvedValue({ removed: true });
    drawPanel();
    const menu = await waitFor(() => {
      const button = actionOf(first, "menu");
      expect(button).not.toBeNull();
      return button as HTMLButtonElement;
    });
    await userEvent.click(menu);
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Remover imagem 1" })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Remover imagem" })
    );
    const notice = await screen.findByText(
      "Imagem 1 removida do produto. Um lugar foi liberado no plano."
    );
    const heading = screen.getByRole("heading", { name: "Imagens associadas" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(document.activeElement).not.toBe(notice.closest('[role="status"]'));
  });
});

describe("o botão Enviar imagem", () => {
  it("fica na tela, desligado, depois do envio: o botão não sai com a foto, e o aviso não pede o foco", async () => {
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
    listProductMedia.mockResolvedValue({ media: [first] });
    drawPanel();
    await screen.findByText("Imagem 1 de 1");
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input as HTMLInputElement, {
      target: {
        files: [new File(["x"], "foto.webp", { type: "image/webp" })],
      },
    });
    const send = await screen.findByRole("button", { name: "Enviar imagem" });
    await waitFor(() =>
      expect((send as HTMLButtonElement).disabled).toBe(false)
    );
    send.focus();
    fireEvent.click(send);
    const notice = await screen.findByText("Imagem adicionada ao produto.");
    expect(send.isConnected).toBe(true);
    await waitFor(() =>
      expect(send.getAttribute("aria-disabled")).toBe("true")
    );
    expect(send.getAttribute("aria-describedby")).toBe(
      "product-media-upload-reason"
    );
    expect(screen.getByText("Escolha uma imagem para enviar.")).toBeTruthy();
    expect(document.activeElement).not.toBe(notice.closest('[role="status"]'));
  });
});

/** The panel under the scope the dialog's tab gives it, with the notice the dialog writes from what the scope reports. */
function TabNotice() {
  const [report, unsent, saves] = useUnsentWorkScope();
  const product = { id: "p1", name: "Camiseta" } as ProductReadModel;
  return (
    <UnsentWorkScope value={report}>
      <StaticOrganizationProvider
        organization={{
          id: "o1",
          name: "Loja",
          role: "owner",
          timezone: "UTC",
        }}
      >
        <ProductMediaPanel organizationId="o1" product={product} />
      </StaticOrganizationProvider>
      <p data-testid="dialog-notice">{noticeOf(unsent, saves, product)}</p>
    </UnsentWorkScope>
  );
}

function noticeOf(
  unsent: boolean,
  saves: readonly string[],
  product: ProductReadModel
): string {
  return unsent ? editNotice(product, false, [{ saves, tab: "imagens" }]) : "";
}

describe("o aviso do diálogo com uma foto escolhida e não enviada", () => {
  it("manda ao botão Enviar imagem da aba Imagens", async () => {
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
    listProductMedia.mockResolvedValue({ media: [first] });
    getVariants.mockResolvedValue({
      configured: false,
      options: [],
      productId: "p1",
      productVersion: 1,
      variants: [],
    });
    render(<TabNotice />);
    await screen.findByText("Imagem 1 de 1");
    expect(screen.getByTestId("dialog-notice").textContent).toBe("");
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input as HTMLInputElement, {
      target: {
        files: [new File(["x"], "foto.webp", { type: "image/webp" })],
      },
    });
    await waitFor(() =>
      expect(screen.getByTestId("dialog-notice").textContent).toBe(
        "Falta tocar em Enviar imagem na aba Imagens."
      )
    );
  });
});

let dropFocusObserver: MutationObserver | null = null;
let focusDrops = 0;

// A browser moves the focus to the body when the focused button turns disabled; happy-dom ignores blur() on a disabled button, so the focus is parked on a throwaway element that is then removed.
function dropFocusWhenDisabled(button: HTMLButtonElement) {
  dropFocusObserver?.disconnect();
  dropFocusObserver = new MutationObserver(() => {
    if (button.disabled && document.activeElement === button) {
      const sink = document.createElement("div");
      sink.tabIndex = -1;
      document.body.append(sink);
      sink.focus();
      sink.remove();
      focusDrops += 1;
    }
  });
  dropFocusObserver.observe(button, {
    attributeFilter: ["disabled"],
    attributes: true,
  });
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
  listProductMedia.mockResolvedValue({ media: [first] });
  drawPanel();
  await screen.findByText("Imagem 1 de 1");
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  fireEvent.change(input as HTMLInputElement, {
    target: {
      files: [new File(["x"], "foto.webp", { type: "image/webp" })],
    },
  });
  const send = await screen.findByRole("button", { name: "Enviar imagem" });
  await waitFor(() => expect((send as HTMLButtonElement).disabled).toBe(false));
  send.focus();
  dropFocusWhenDisabled(send as HTMLButtonElement);
  return send as HTMLButtonElement;
}

describe("o foco depois de enviar uma imagem", () => {
  it("sucesso: o foco vai ao botão Escolher imagem, já ligado", async () => {
    uploadProductMedia.mockResolvedValue({});
    const send = await prepareImageToSend();
    fireEvent.click(send);
    await screen.findByText("Imagem adicionada ao produto.");
    const pick = screen.getByRole("button", { name: "Escolher imagem" });
    await waitFor(() => expect(document.activeElement).toBe(pick));
    expect((pick as HTMLButtonElement).disabled).toBe(false);
  });

  it("erro: o foco, perdido quando o botão desligou, volta a Enviar imagem já ligado", async () => {
    uploadProductMedia.mockRejectedValue(new Error("falhou"));
    const send = await prepareImageToSend();
    fireEvent.click(send);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    await waitFor(() => expect(send.disabled).toBe(false));
    expect(focusDrops).toBe(1);
    await waitFor(() => expect(document.activeElement).toBe(send));
    expect(screen.queryByText("Imagem adicionada ao produto.")).toBeNull();
  });

  it("limite do plano: o foco fica no aviso do limite, não em Enviar imagem", async () => {
    uploadProductMedia.mockRejectedValue(
      new MediaUploadHttpError(
        "entitlement_limit_reached",
        403,
        undefined,
        "images.active.max"
      )
    );
    const send = await prepareImageToSend();
    fireEvent.click(send);
    await screen.findByText(STORE_IMAGES_LIMIT_REACHED);
    await waitFor(() => expect(send.disabled).toBe(false));
    expect(document.activeElement).not.toBe(send);
    expect(document.activeElement).toBe(
      screen.getByText(STORE_IMAGES_LIMIT_REACHED).closest("[tabindex='-1']")
    );
  });
});

const CONFIGURE_VARIANTS_NOTICE = /Configure as variantes do produto/;

describe("a leitura das variantes que falha de passagem", () => {
  it("lê de novo sozinha e oferece as variantes, sem cair na falha", async () => {
    vi.useFakeTimers();
    try {
      listProductMedia.mockResolvedValue({ media: [] });
      getVariants
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce({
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
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(getVariants).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Azul")).toBeNull();

      await act(() => vi.advanceTimersByTimeAsync(2000));

      expect(getVariants).toHaveBeenCalledTimes(2);
      expect(getVariants).toHaveBeenLastCalledWith(
        { id: "p1", organizationId: "o1" },
        { signal: expect.any(AbortSignal) }
      );
      expect(screen.getByText("Associar também às variantes")).not.toBeNull();
      expect(screen.getByText("Azul")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("depois das 3 leituras que falham de passagem, para de ler e não oferece variantes nem o aviso de configurar", async () => {
    vi.useFakeTimers();
    try {
      listProductMedia.mockResolvedValue({ media: [] });
      getVariants.mockRejectedValue(new TypeError("Failed to fetch"));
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
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(getVariants).toHaveBeenCalledTimes(1);

      await act(() => vi.advanceTimersByTimeAsync(10_000));

      expect(getVariants).toHaveBeenCalledTimes(3);
      expect(screen.queryByText("Associar também às variantes")).toBeNull();
      expect(screen.queryByText(CONFIGURE_VARIANTS_NOTICE)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
