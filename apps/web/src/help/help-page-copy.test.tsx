// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DPO_EMAIL, SUPPORT_EMAIL } from "../lib/support-contact";
import { HelpPage } from "./help-page";

const VISIBLE = { selector: '[aria-hidden="true"]' };

describe("Copiar o e-mail da Ajuda", () => {
  const writeText = vi.fn();
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
  });
  afterEach(cleanup);

  it("has a Copiar button beside each address, and each copies its own", async () => {
    render(<HelpPage />);
    const buttons = [SUPPORT_EMAIL, DPO_EMAIL].map((address) =>
      screen.getByRole("button", { name: `Copiar ${address}` })
    );
    await act(async () => {
      buttons[1]?.click();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith(DPO_EMAIL);
    expect(screen.getByText("E-mail copiado.")).toBeTruthy();
  });

  it("says so when the clipboard is not there, and the address stays a link", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    render(<HelpPage />);
    await act(async () => {
      screen.getByRole("button", { name: `Copiar ${SUPPORT_EMAIL}` }).click();
      await Promise.resolve();
    });
    expect(
      screen.getByText(
        "Não foi possível copiar. Selecione o e-mail e copie.",
        VISIBLE
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("link", {
        name: `Escrever para o suporte: ${SUPPORT_EMAIL}`,
      })
    ).toBeTruthy();
  });
});

describe("Copiar da Ajuda volta depois de 2 s", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("o botão vira Copiado, a frase para leitor de tela some e o nome volta", async () => {
    render(<HelpPage />);
    await act(async () => {
      screen.getByRole("button", { name: `Copiar ${SUPPORT_EMAIL}` }).click();
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Copiado" })).toBeTruthy();
    expect(screen.getByText("E-mail copiado.")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(
      screen.getByRole("button", { name: `Copiar ${SUPPORT_EMAIL}` })
    ).toBeTruthy();
    expect(screen.queryByText("E-mail copiado.")).toBeNull();
  });

  it("falha depois de um sucesso: a frase de falha fica e o botão volta a Copiar", async () => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("recusado"));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const failure = "Não foi possível copiar. Selecione o e-mail e copie.";
    render(<HelpPage />);
    await act(async () => {
      screen.getByRole("button", { name: `Copiar ${SUPPORT_EMAIL}` }).click();
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Copiado" })).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    await act(async () => {
      screen.getByRole("button", { name: "Copiado" }).click();
      await Promise.resolve();
    });
    expect(screen.getByText(failure, VISIBLE)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: `Copiar ${SUPPORT_EMAIL}` })
    ).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByText(failure, VISIBLE)).toBeTruthy();
  });
});
