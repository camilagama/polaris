// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  get: vi.fn(),
  /** The function the screen hands to `useConnectionReturn`: the test calls it when the connection "comes back". */
  onReturn: null as null | (() => void),
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    server.onReturn = onReturn;
    return true;
  },
  workerAnswers: server.workerAnswers,
}));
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
const RETRY = { name: "Tentar novamente" };

const noAnswer = () => new TypeError("Failed to fetch");
const serverError = { code: "INTERNAL_SERVER_ERROR" };

const skeleton = () => document.querySelector('[data-slot="field-skeleton"]');

function connectionReturns() {
  return act(async () => {
    await Promise.resolve(server.onReturn?.());
  });
}

async function openTab() {
  await act(async () => {
    await Promise.resolve(render(<StockAlertTab />));
  });
}

/** The first read gets no answer; the one made when the connection returns is refused by the server. */
async function dropThenServerError() {
  server.get
    .mockRejectedValueOnce(noAnswer())
    .mockRejectedValueOnce(serverError);
  server.workerAnswers.mockResolvedValue(false);
  await openTab();
  await connectionReturns();
  expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
}

/** Presses "Tentar novamente" and leaves that read without an answer until the returned function is called. */
async function retryAndHoldTheAnswer() {
  let answer: (settings: { lowStockThreshold: number }) => void = () =>
    undefined;
  server.get.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  await act(async () => {
    await Promise.resolve(fireEvent.click(screen.getByRole("button", RETRY)));
  });
  return (lowStockThreshold: number) =>
    act(async () => {
      await Promise.resolve(answer({ lowStockThreshold }));
    });
}

describe("Estoque nas Configurações, erro do servidor na leitura feita depois de uma queda", () => {
  beforeEach(() => {
    localStorage.clear();
    server.get.mockReset();
    server.onReturn = null;
    server.workerAnswers.mockReset();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("'Tentar novamente' mostra o esqueleto enquanto a resposta não chega", async () => {
    await dropThenServerError();

    await retryAndHoldTheAnswer();

    expect(server.get).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(skeleton()).not.toBeNull();
  });

  it("a leitura seguinte que dá certo mostra o campo com o limite", async () => {
    await dropThenServerError();
    const answer = await retryAndHoldTheAnswer();

    await answer(3);

    expect(screen.getByLabelText<HTMLInputElement>(FIELD).value).toBe("3");
    expect(skeleton()).toBeNull();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("a volta da conexão não relê sozinha a tela que mostra o erro do servidor", async () => {
    await dropThenServerError();
    server.get.mockResolvedValue({ lowStockThreshold: 3 });

    await connectionReturns();

    expect(server.get).toHaveBeenCalledTimes(2);
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
  });

  it("uma leitura antiga sem resposta não faz a tela com o erro mais novo voltar a ler sozinha", async () => {
    let probeAnswers: (answers: boolean) => void = () => undefined;
    server.get
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce(serverError)
      .mockResolvedValue({ lowStockThreshold: 3 });
    server.workerAnswers.mockResolvedValueOnce(false).mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        probeAnswers = resolve;
      })
    );
    await openTab();
    await connectionReturns();
    await connectionReturns();
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();

    await act(async () => {
      await Promise.resolve(probeAnswers(false));
    });
    await connectionReturns();

    expect(server.get).toHaveBeenCalledTimes(3);
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
  });
});
