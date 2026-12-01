// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readClosedStores,
  rememberClosedStores,
} from "../organization/closed-stores-memory";
import { FirstAccess } from "./first-access";

const listClosed = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { organization: { listClosed: () => listClosed() } },
}));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const azul = { id: "org-a", name: "Loja Azul", phase: "closed" };
const verde = { id: "org-b", name: "Loja Verde", phase: "closed" };

const replace = vi.fn<(url: string | URL) => void>();

function renderFirstAccess() {
  return render(
    <FirstAccess>
      <p>formulário</p>
    </FirstAccess>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  listClosed.mockReset();
  replace.mockReset();
  vi.spyOn(window.location, "replace").mockImplementation(replace);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FirstAccess", () => {
  it("Abrir outra loja mostra o formulário sem ler nada e tira a marca do endereço", () => {
    window.history.replaceState({}, "", "/?nova-loja=1");
    renderFirstAccess();
    expect(listClosed).not.toHaveBeenCalled();
    expect(screen.getByText("formulário")).toBeTruthy();
    expect(screen.queryByText("Carregando…")).toBeNull();
    expect(window.location.search).toBe("");
  });

  it("a marca sai do endereço e os outros parâmetros ficam", () => {
    window.history.replaceState({}, "", "/?nova-loja=1&x=2");
    renderFirstAccess();
    expect(window.location.search).toBe("?x=2");
  });

  it("uma loja encerrada leva ao painel dela e fica lembrada", async () => {
    listClosed.mockResolvedValue({ organizations: [azul] });
    renderFirstAccess();
    expect(screen.getByText("Carregando…")).toBeTruthy();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/loja-encerrada?loja=org-a")
    );
    expect(screen.queryByText("formulário")).toBeNull();
    expect(readClosedStores(window.localStorage)).toEqual([
      { id: "org-a", name: "Loja Azul" },
    ]);
  });

  it("duas lojas encerradas levam ao painel sem escolher uma", async () => {
    listClosed.mockResolvedValue({ organizations: [azul, verde] });
    renderFirstAccess();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/loja-encerrada")
    );
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("a loja purgada não manda ninguém ao painel e não fica lembrada", async () => {
    rememberClosedStores(window.localStorage, [
      { id: "org-p", name: "Loja Velha" },
    ]);
    listClosed.mockResolvedValue({
      organizations: [{ id: "org-p", name: "Loja Velha", phase: "purged" }],
    });
    renderFirstAccess();
    expect(await screen.findByText("formulário")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
    expect(readClosedStores(window.localStorage)).toEqual([]);
  });

  it("sem nenhuma loja encerrada mostra o formulário", async () => {
    listClosed.mockResolvedValue({ organizations: [] });
    renderFirstAccess();
    expect(await screen.findByText("formulário")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a leitura que falha mostra o formulário", async () => {
    listClosed.mockRejectedValue(new Error("rede"));
    renderFirstAccess();
    expect(await screen.findByText("formulário")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a resposta que chega depois de sair não navega", async () => {
    const reading = deferred<{ organizations: (typeof azul)[] }>();
    listClosed.mockReturnValue(reading.promise);
    const view = renderFirstAccess();
    expect(listClosed).toHaveBeenCalledTimes(1);
    view.unmount();
    reading.resolve({ organizations: [azul] });
    await reading.promise;
    await Promise.resolve();
    expect(replace).not.toHaveBeenCalled();
  });
});
