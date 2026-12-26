// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "../lib/breakpoints";
import { App } from "./app";

vi.mock("../lib/current-organization", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/current-organization")>()),
  OrganizationProvider: () => <p>app da loja</p>,
}));

const replace = vi.fn<(url: string | URL) => void>();
const address = () => `${window.location.pathname}${window.location.search}`;

function onPhone() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: query === PHONE_QUERY,
    media: query,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  replace.mockReset();
  vi.spyOn(window.location, "replace").mockImplementation(replace);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

describe("App: endereços antigos", () => {
  it("o retorno antigo do pagamento vai para a Assinatura sem desenhar o app antes", () => {
    window.history.replaceState({}, "", "/?assinatura=concluida");

    const { container } = render(<App />);

    expect(replace).toHaveBeenCalledExactlyOnceWith(
      "/configuracoes?aba=assinatura&retorno=concluida"
    );
    expect(container.textContent).toBe("");
  });

  it("no computador, uma tela que virou aba abre no novo endereço sem criar um passo no histórico", () => {
    window.history.replaceState({}, "", "/payment-profiles");
    const { length } = window.history;

    render(<App />);

    expect(screen.getByText("app da loja")).toBeTruthy();
    expect(address()).toBe("/configuracoes");
    expect(window.history.length).toBe(length);
  });

  it("no celular, o endereço novo nomeia a aba, para abrir a tela e não a lista", () => {
    onPhone();
    window.history.replaceState({}, "", "/payment-profiles");

    render(<App />);

    expect(address()).toBe("/configuracoes?aba=formas-de-receber");
  });
});
