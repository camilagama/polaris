// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app";

vi.mock("../sign-in/sign-in-page", () => ({
  SignInPage: () => <p>tela de entrada</p>,
}));

const replace = vi.fn<(url: string | URL) => void>();

beforeEach(() => {
  replace.mockReset();
  vi.spyOn(window.location, "replace").mockImplementation(replace);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("App: o endereço da tela de entrada", () => {
  it("em /entrar abre a tela de entrada e não recarrega a página", async () => {
    window.history.replaceState({}, "", "/entrar");
    render(<App />);
    expect(await screen.findByText("tela de entrada")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("em /entrar/ troca para o endereço sem a barra final, guarda a busca e o trecho, e não desenha a tela", () => {
    window.history.replaceState({}, "", "/entrar/?de=loja#abrir");
    const { container } = render(<App />);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/entrar?de=loja#abrir");
    expect(container.textContent).toBe("");
  });
});
