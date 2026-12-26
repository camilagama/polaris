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
const KEY =
  "polaris.offline.stockSettings.0199c2d0-0000-7000-8000-00000000a001";

const noAnswer = () => new TypeError("Failed to fetch");
const skeleton = () => document.querySelector('[data-slot="field-skeleton"]');

function connectionReturns() {
  return act(async () => {
    await Promise.resolve(server.onReturn?.());
  });
}

async function openTab() {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = await Promise.resolve(render(<StockAlertTab />));
  });
  return view as ReturnType<typeof render>;
}

function holdNextRead() {
  let resolve: (settings: { lowStockThreshold: number }) => void = () =>
    undefined;
  let reject: (error: unknown) => void = () => undefined;
  server.get.mockReturnValueOnce(
    new Promise((done, fail) => {
      resolve = done;
      reject = fail;
    })
  );
  return {
    answer: (lowStockThreshold: number) =>
      act(async () => {
        await Promise.resolve(resolve({ lowStockThreshold }));
      }),
    fail: (error: unknown) =>
      act(async () => {
        await Promise.resolve(reject(error));
      }),
  };
}

/** The tab opens without a connection, so each return of the connection reads again while nothing was read. */
async function openOffline() {
  server.get.mockRejectedValueOnce(noAnswer());
  await openTab();
}

describe("Estoque nas Configurações, uma leitura deixada para trás", () => {
  beforeEach(() => {
    localStorage.clear();
    server.get.mockReset();
    server.onReturn = null;
    server.workerAnswers.mockReset();
    server.workerAnswers.mockResolvedValue(false);
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("que responde depois da mais nova não troca o que se digitou nem a cópia do aparelho", async () => {
    await openOffline();
    const older = holdNextRead();
    await connectionReturns();
    server.get.mockResolvedValueOnce({ lowStockThreshold: 5 });
    await connectionReturns();
    const field = screen.getByLabelText<HTMLInputElement>(FIELD);
    fireEvent.change(field, { target: { value: "7" } });

    await older.answer(3);

    expect(field.value).toBe("7");
    expect(localStorage.getItem(KEY)).toBe('{"lowStockThreshold":5}');
  });

  it("que falha enquanto a mais nova não respondeu não tira o esqueleto", async () => {
    await openOffline();
    const older = holdNextRead();
    await connectionReturns();
    holdNextRead();
    await connectionReturns();
    expect(skeleton()).not.toBeNull();

    await older.fail(noAnswer());

    expect(skeleton()).not.toBeNull();
  });

  it("de uma aba já fechada não grava por cima da cópia que a aba reaberta leu", async () => {
    const abandoned = holdNextRead();
    const view = await openTab();
    view.unmount();
    server.get.mockResolvedValueOnce({ lowStockThreshold: 5 });
    await openTab();

    await abandoned.answer(3);

    expect(localStorage.getItem(KEY)).toBe('{"lowStockThreshold":5}');
  });
});
