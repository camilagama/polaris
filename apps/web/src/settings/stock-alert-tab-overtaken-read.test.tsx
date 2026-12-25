// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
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

/** What `fetch` throws when the request never got an answer. */
const noAnswer = () => new TypeError("Failed to fetch");

function connectionReturns() {
  return act(async () => {
    await Promise.resolve(server.onReturn?.());
  });
}

/**
 * The tab opens without a connection; the connection returns and that read fails too, and is left waiting for the
 * probe. `answer` delivers what the probe found.
 */
async function leaveAReadWaitingForTheProbe() {
  let answer: (answers: boolean) => void = () => undefined;
  server.get
    .mockRejectedValueOnce(noAnswer())
    .mockRejectedValueOnce(noAnswer());
  server.workerAnswers.mockResolvedValueOnce(false).mockReturnValueOnce(
    new Promise<boolean>((resolve) => {
      answer = resolve;
    })
  );
  await act(async () => {
    await Promise.resolve(render(<StockAlertTab />));
  });
  await connectionReturns();
  expect(server.workerAnswers).toHaveBeenCalledTimes(2);
  return (answers: boolean) =>
    act(async () => {
      await Promise.resolve(answer(answers));
    });
}

describe("Estoque nas Configurações, uma leitura antiga que falha depois de outra mais nova", () => {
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

  it.each([
    { answers: true, probe: "responde" },
    { answers: false, probe: "não responde" },
  ])(
    "o limite carregado fica, sem erro nem nova espera, quando o Worker depois $probe",
    async ({ answers }) => {
      const answerProbe = await leaveAReadWaitingForTheProbe();
      server.get.mockResolvedValue({ lowStockThreshold: 3 });
      await connectionReturns();
      const field = screen.getByLabelText<HTMLInputElement>(FIELD);
      expect(field.value).toBe("3");

      await answerProbe(answers);

      expect(field.value).toBe("3");
      expect(screen.queryByText(LOAD_ERROR)).toBeNull();
      // a tab left waiting for the connection would read again on its return
      await connectionReturns();
      expect(server.get).toHaveBeenCalledTimes(3);
    }
  );

  it.each([
    { answers: true, probe: "responde" },
    { answers: false, probe: "não responde" },
  ])(
    "o erro da leitura mais nova não muda quando o Worker depois $probe à antiga",
    async ({ answers }) => {
      const answerProbe = await leaveAReadWaitingForTheProbe();
      server.get.mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" });
      await connectionReturns();
      const message = screen.getByText(LOAD_ERROR).textContent;

      await answerProbe(answers);

      expect(screen.getByText(LOAD_ERROR).textContent).toBe(message);
    }
  );
});
