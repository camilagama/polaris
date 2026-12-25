// @vitest-environment happy-dom
import type { PublicCatalogProfileReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SwitchCard } from "./public-catalog-panels";

const ADDRESS = "https://catalogo.example/loja-da-ana";
const SHARE_NAME = "Compartilhar o endereço do catálogo";
const SHARE_FAILED = "Não foi possível compartilhar. Copie o endereço.";
const COPY_DONE = "Endereço copiado.";
const none = () => undefined;

const profile: PublicCatalogProfileReadModel = {
  description: null,
  instagram: null,
  publicName: "Loja da Ana",
  published: true,
  slug: "loja-da-ana",
  version: 2,
  whatsapp: null,
};

interface CardOptions {
  online?: boolean;
  visibility?: "live" | "off" | "waiting-plan";
}

function renderCard({ online = true, visibility = "live" }: CardOptions = {}) {
  return render(
    <SwitchCard
      canOpenSubscription
      changed={false}
      feedback={{ error: null, notice: null }}
      online={online}
      onToggle={none}
      pending={false}
      planBlocks={visibility === "waiting-plan"}
      profile={profile}
      publicOrigin="https://catalogo.example"
      visibility={visibility}
    />
  );
}

function setNavigator(name: "clipboard" | "share", value: unknown) {
  Object.defineProperty(navigator, name, { configurable: true, value });
}

const refusal = (name: string) => () =>
  Promise.reject(new DOMException("recusado", name));

const shareButton = () => screen.getByRole("button", { name: SHARE_NAME });

async function click(button: HTMLElement) {
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
}

const copy = () => click(screen.getByRole("button", { name: "Copiar" }));

/** The single line of notices under the address row. */
const noticeLine = () =>
  screen.getByRole("button", { name: SHARE_NAME }).closest(".mt-3")
    ?.lastElementChild?.textContent;

describe("Compartilhar o endereço do catálogo no ar", () => {
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(navigator, "share");
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("com navigator.share o botão de contorno aparece ao lado de Copiar e chama com o endereço da tela, sem texto nem título", () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setNavigator("share", share);
    renderCard();
    const button = shareButton();
    const copyButton = screen.getByRole("button", { name: "Copiar" });
    expect(button.textContent).toBe("Compartilhar");
    expect(button.parentElement).toBe(copyButton.parentElement);
    expect(button.previousElementSibling).toBe(copyButton);
    expect(button.getAttribute("data-slot")).toBe(
      copyButton.getAttribute("data-slot")
    );
    expect(button.className).toBe(copyButton.className);
    button.click();
    // called inside the click itself: the browser refuses a share that waits for anything first
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ url: ADDRESS });
    expect(screen.getByText(ADDRESS)).toBeTruthy();
  });

  it("sem navigator.share não há botão, nem desligado, e a fileira é o link com o endereço e Copiar", () => {
    renderCard();
    expect(screen.queryByRole("button", { name: SHARE_NAME })).toBeNull();
    expect(screen.queryByText("Compartilhar")).toBeNull();
    const row = screen.getByRole("button", { name: "Copiar" })
      .parentElement as HTMLElement;
    expect(Array.from(row.children, (child) => child.tagName)).toEqual([
      "P",
      "BUTTON",
    ]);
  });

  it.each(["off", "waiting-plan"] as const)(
    "com o catálogo %s não há Compartilhar nem Copiar",
    (visibility) => {
      setNavigator("share", vi.fn());
      renderCard({ visibility });
      expect(screen.queryByRole("button", { name: SHARE_NAME })).toBeNull();
      expect(screen.queryByRole("button", { name: "Copiar" })).toBeNull();
    }
  );

  it("sem conexão o botão continua funcionando", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setNavigator("share", share);
    renderCard({ online: false });
    expect(shareButton().getAttribute("aria-disabled")).toBeNull();
    expect((shareButton() as HTMLButtonElement).disabled).toBe(false);
    await click(shareButton());
    expect(share).toHaveBeenCalledWith({ url: ADDRESS });
  });

  it.each(["AbortError", "InvalidStateError"])(
    "%s não mostra mensagem",
    async (name) => {
      const share = vi.fn(refusal(name));
      setNavigator("share", share);
      renderCard();
      await click(shareButton());
      expect(share).toHaveBeenCalledTimes(1);
      expect(noticeLine()).toBe("");
    }
  );

  it.each(["NotAllowedError", "DataError"])(
    "%s mostra a frase exata e o endereço continua",
    async (name) => {
      setNavigator("share", vi.fn(refusal(name)));
      renderCard();
      await click(shareButton());
      expect(noticeLine()).toBe(SHARE_FAILED);
      expect(screen.getByText(ADDRESS)).toBeTruthy();
    }
  );

  it("a falha troca o Endereço copiado. anterior, na mesma linha", async () => {
    setNavigator("clipboard", {
      writeText: vi.fn().mockResolvedValue(undefined),
    });
    setNavigator("share", vi.fn(refusal("NotAllowedError")));
    renderCard();
    await copy();
    expect(noticeLine()).toBe(COPY_DONE);
    await click(shareButton());
    expect(noticeLine()).toBe(SHARE_FAILED);
    expect(screen.queryByText(COPY_DONE)).toBeNull();
  });

  it("cancelar não apaga o que já estava na linha", async () => {
    setNavigator("clipboard", {
      writeText: vi.fn().mockResolvedValue(undefined),
    });
    setNavigator("share", vi.fn(refusal("AbortError")));
    renderCard();
    await copy();
    await click(shareButton());
    expect(noticeLine()).toBe(COPY_DONE);
  });

  it("um compartilhar que dá certo tira a frase de falha e deixa o Endereço copiado.", async () => {
    setNavigator("clipboard", {
      writeText: vi.fn().mockResolvedValue(undefined),
    });
    const share = vi
      .fn()
      .mockImplementationOnce(refusal("NotAllowedError"))
      .mockResolvedValue(undefined);
    setNavigator("share", share);
    renderCard();
    await click(shareButton());
    await click(shareButton());
    expect(noticeLine()).toBe("");
    await copy();
    await click(shareButton());
    expect(noticeLine()).toBe(COPY_DONE);
  });
});
