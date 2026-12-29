// @vitest-environment happy-dom
import type { LegalDocumentId } from "@polaris/domain/legal/legal-documents";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reload = vi.fn<() => void>();

/**
 * The app with a text chunk of the test's choice. `lazy` keeps the first answer of a chunk for good, so each case
 * imports the app anew.
 */
async function legalApp(textChunk: () => Promise<unknown>) {
  vi.resetModules();
  vi.doMock("./legal-page", textChunk);
  const { LegalApp } = await import("./legal-app");
  return (document: LegalDocumentId) => <LegalApp document={document} />;
}

const textThatArrives = () => vi.importActual("./legal-page");
const textThatFails = () => Promise.reject(new Error("o arquivo não veio"));

function title() {
  return screen.getByRole("heading", { level: 1 }).textContent;
}

beforeEach(() => {
  reload.mockReset();
  window.document.title = "";
  vi.spyOn(window.location, "reload").mockImplementation(reload);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.doUnmock("./legal-page");
});

describe("a página legal enquanto o texto carrega e depois", () => {
  it("mostra o título e a espera, e depois o texto do mesmo documento", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const page = await legalApp(async () => {
      await held;
      return textThatArrives();
    });

    render(page("privacy"));

    expect(title()).toBe("Política de Privacidade");
    expect(screen.getByRole("status").textContent).toBe("Carregando…");
    expect(window.document.title).toBe("Política de Privacidade · Polaris");

    release();

    expect(
      await screen.findByRole("navigation", { name: "Sumário" })
    ).toBeTruthy();
    expect(title()).toBe("Política de Privacidade");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a aba do navegador acompanha a troca de documento", async () => {
    const page = await legalApp(textThatArrives);
    const view = render(page("terms"));
    await screen.findByRole("navigation", { name: "Sumário" });
    expect(window.document.title).toBe("Termos de Uso · Polaris");

    view.rerender(page("privacy"));

    expect(title()).toBe("Política de Privacidade");
    expect(window.document.title).toBe("Política de Privacidade · Polaris");
  });
});

describe("a página legal cujo texto não carrega", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("com conexão, diz que não abriu e Tentar novamente recarrega a página", async () => {
    const page = await legalApp(textThatFails);

    render(page("privacy"));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Não foi possível abrir esta página."
    );
    expect(title()).toBe("Política de Privacidade");
    expect(reload).not.toHaveBeenCalled();

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("sem conexão, diz que é a conexão", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const page = await legalApp(textThatFails);

    render(page("privacy"));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Sem conexão. Abra de novo quando a conexão voltar."
    );
  });
});
