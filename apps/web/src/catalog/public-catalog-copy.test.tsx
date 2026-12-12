// @vitest-environment happy-dom
import type { PublicCatalogProfileReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SwitchCard } from "./public-catalog-panels";

const RE_ABRIR = /Abrir o catálogo/;
const none = () => undefined;
const ADDRESS = "https://catalogo.example/loja-da-ana";

const profile: PublicCatalogProfileReadModel = {
  description: null,
  instagram: null,
  publicName: "Loja da Ana",
  published: true,
  slug: "loja-da-ana",
  version: 2,
  whatsapp: null,
};

function renderLive() {
  return render(
    <SwitchCard
      canOpenSubscription
      changed={false}
      feedback={{ error: null, notice: null }}
      online
      onToggle={none}
      pending={false}
      planBlocks={false}
      profile={profile}
      publicOrigin="https://catalogo.example"
      visibility="live"
    />
  );
}

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value,
  });
}

describe("Copiar do endereço do catálogo no ar", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("vira Copiado por 2 s e volta, e a linha de aviso fica", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    renderLive();
    await act(async () => {
      screen.getByRole("button", { name: "Copiar" }).click();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith(ADDRESS);
    expect(screen.getByRole("button", { name: "Copiado" })).toBeTruthy();
    expect(screen.getAllByText("Endereço copiado.")).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999);
    });
    expect(screen.getByRole("button", { name: "Copiado" })).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByRole("button", { name: "Copiar" })).toBeTruthy();
    expect(screen.getByText("Endereço copiado.")).toBeTruthy();
  });

  it("sem a área de transferência o botão não muda", async () => {
    setClipboard(undefined);
    renderLive();
    await act(async () => {
      screen.getByRole("button", { name: "Copiar" }).click();
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Copiar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copiado" })).toBeNull();
    expect(
      screen.getByText("Não foi possível copiar. Selecione o endereço e copie.")
    ).toBeTruthy();
  });

  it("se a área de transferência recusar o botão também não muda", async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValue(new Error("negado")) });
    renderLive();
    await act(async () => {
      screen.getByRole("button", { name: "Copiar" }).click();
      await Promise.resolve();
    });
    expect(screen.queryByRole("button", { name: "Copiado" })).toBeNull();
    expect(
      screen.getByText("Não foi possível copiar. Selecione o endereço e copie.")
    ).toBeTruthy();
  });

  it("o link, o endereço e Copiar ficam na mesma fileira, e o aviso numa linha sob ela", () => {
    setClipboard({ writeText: vi.fn() });
    renderLive();
    const button = screen.getByRole("button", { name: "Copiar" });
    const row = button.parentElement as HTMLElement;
    expect(row.contains(screen.getByRole("link", { name: RE_ABRIR }))).toBe(
      true
    );
    expect(row.contains(screen.getByText(ADDRESS))).toBe(true);
    expect(row.className).toContain("flex-wrap");
    expect(row.className).toContain("gap-x-3");
    expect(row.className).toContain("gap-y-5");
    const status = row.nextElementSibling;
    expect(status?.getAttribute("role")).toBe("status");
    expect(status?.parentElement).toBe(row.parentElement);
  });
});
