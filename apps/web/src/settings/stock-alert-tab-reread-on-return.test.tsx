// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";

const server = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { stockSettings: { get: server.get, save: vi.fn() } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { StockAlertTab } = await import("./stock-alert-tab");

const FIELD = "Avisar quando restarem até";
const LOAD_ERROR = /Não foi possível carregar o aviso de estoque baixo/;

const noAnswer = () => new TypeError("Failed to fetch");
const serverError = { code: "INTERNAL_SERVER_ERROR" };
const skeleton = () => document.querySelector('[data-slot="field-skeleton"]');

/** The connection of the tab: the screen's own hook sees it drop and come back. */
let up = true;
const listeners = new Set<() => void>();

function connection(online: boolean) {
  return act(async () => {
    up = online;
    for (const listener of listeners) {
      listener();
    }
    await Promise.resolve();
  });
}

async function dropAndReturn() {
  await connection(false);
  await connection(true);
}

async function openTab() {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = await Promise.resolve(render(<StockAlertTab />));
  });
  return view as ReturnType<typeof render>;
}

function holdNextRead() {
  let answer: (settings: { lowStockThreshold: number }) => void = () =>
    undefined;
  server.get.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  return (lowStockThreshold: number) =>
    act(async () => {
      await Promise.resolve(answer({ lowStockThreshold }));
    });
}

const fieldValue = () => screen.getByLabelText<HTMLInputElement>(FIELD).value;

describe("Estoque nas Configurações, o que a volta da conexão lê", () => {
  beforeEach(() => {
    localStorage.clear();
    server.get.mockReset();
    up = true;
    listeners.clear();
    vi.spyOn(browserConnection, "isOnline").mockImplementation(() => up);
    vi.spyOn(browserConnection, "subscribe").mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
    // no answer of the probe: a read with no answer counts as offline
    vi.spyOn(browserConnection, "probeNow").mockResolvedValue("offline");
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("com o erro do servidor e nada lido, a queda e volta lê uma vez e mostra o campo", async () => {
    server.get
      .mockRejectedValueOnce(serverError)
      .mockResolvedValue({ lowStockThreshold: 3 });
    await openTab();
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();

    await dropAndReturn();

    expect(server.get).toHaveBeenCalledTimes(2);
    expect(fieldValue()).toBe("3");
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("o foco que estava em 'Tentar novamente' vai ao título quando o aviso sai sozinho", async () => {
    server.get
      .mockRejectedValueOnce(serverError)
      .mockResolvedValue({ lowStockThreshold: 3 });
    await openTab();
    screen.getByRole("button", { name: "Tentar novamente" }).focus();

    await dropAndReturn();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Estoque" })
    );
  });

  it("com o erro do servidor e sem queda, não lê sozinha", async () => {
    server.get.mockRejectedValue(serverError);
    const view = await openTab();

    await act(async () => {
      view.rerender(<StockAlertTab />);
      await new Promise<void>((done) => setImmediate(done));
    });

    expect(server.get).toHaveBeenCalledTimes(1);
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
  });

  it("a releitura depois do erro do servidor mostra o esqueleto até a resposta", async () => {
    server.get.mockRejectedValueOnce(serverError);
    await openTab();
    const answer = holdNextRead();

    await dropAndReturn();

    expect(skeleton()).not.toBeNull();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    await answer(3);
    expect(skeleton()).toBeNull();
    expect(fieldValue()).toBe("3");
  });

  it("a releitura da tela que não carregou sem conexão mostra o esqueleto até a resposta", async () => {
    server.get.mockRejectedValueOnce(noAnswer());
    await openTab();
    expect(skeleton()).toBeNull();
    const answer = holdNextRead();

    await dropAndReturn();

    expect(skeleton()).not.toBeNull();
    await answer(3);
    expect(skeleton()).toBeNull();
    expect(fieldValue()).toBe("3");
  });

  it("uma queda durante a releitura tira o esqueleto, e a volta seguinte lê de novo", async () => {
    server.get.mockRejectedValueOnce(noAnswer());
    await openTab();
    holdNextRead();
    await dropAndReturn();
    server.get.mockResolvedValue({ lowStockThreshold: 3 });

    await connection(false);
    expect(skeleton()).toBeNull();
    await connection(true);

    expect(server.get).toHaveBeenCalledTimes(3);
    expect(fieldValue()).toBe("3");
  });

  it("com o limite já na tela, a queda e volta não lê de novo", async () => {
    server.get.mockResolvedValue({ lowStockThreshold: 3 });
    await openTab();

    await dropAndReturn();

    expect(server.get).toHaveBeenCalledTimes(1);
    expect(fieldValue()).toBe("3");
  });
});
