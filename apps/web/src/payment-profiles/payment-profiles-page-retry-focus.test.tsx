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
  list: vi.fn(),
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
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: {
      archive: vi.fn(),
      create: vi.fn(),
      list: server.list,
      restore: vi.fn(),
      update: vi.fn(),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const LOAD_ERROR = /Não foi possível carregar as formas de receber/;
const NOT_LOADED_TEXT =
  "As formas de receber não carregaram. Elas aparecem quando a conexão voltar.";
const RETRY = { name: "Tentar novamente" };
const serverError = () => ({ code: "INTERNAL_SERVER_ERROR" });

interface Deferred {
  reject: (cause: unknown) => void;
  resolve: (value: unknown) => void;
}

/** A read that stays open until the test answers it. */
function pendingRead(): Deferred {
  let settle: Deferred | undefined;
  server.list.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        settle = { reject, resolve };
      })
  );
  return {
    reject: (cause) => settle?.reject(cause),
    resolve: (value) => settle?.resolve(value),
  };
}

async function renderFailed() {
  server.list.mockRejectedValueOnce(serverError());
  render(<PaymentProfilesPage />);
  await screen.findByText(LOAD_ERROR);
}

function focusRetry(): HTMLElement {
  const retry = screen.getByRole("button", RETRY);
  retry.focus();
  fireEvent.focus(retry);
  return retry;
}

function title(): HTMLElement {
  return screen.getByRole("heading", { name: "Formas de receber" });
}

describe("Formas de receber, Tentar novamente da lista", () => {
  beforeEach(() => {
    server.list.mockReset();
    server.workerAnswers.mockReset();
    server.workerAnswers.mockResolvedValue(true);
  });
  afterEach(cleanup);

  it("leva o foco ao título e o deixa lá quando a lista chega", async () => {
    await renderFailed();
    const read = pendingRead();
    fireEvent.click(focusRetry());
    expect(screen.queryByRole("button", RETRY)).toBeNull();
    expect(document.activeElement).toBe(title());
    await act(async () => read.resolve({ profiles: [] }));
    expect(
      await screen.findByText("Nenhuma forma de receber cadastrada.")
    ).toBeTruthy();
    expect(document.activeElement).toBe(title());
  });

  it("deixa o foco no título quando a leitura falha de novo", async () => {
    await renderFailed();
    const read = pendingRead();
    fireEvent.click(focusRetry());
    expect(document.activeElement).toBe(title());
    await act(async () => read.reject(serverError()));
    expect(await screen.findByRole("button", RETRY)).toBeTruthy();
    expect(document.activeElement).toBe(title());
  });

  it("não tira o foco do controle para onde a pessoa já foi", async () => {
    await renderFailed();
    const read = pendingRead();
    const retry = focusRetry();
    const archived = screen.getByRole("checkbox", {
      name: "Incluir arquivados",
    });
    archived.focus();
    fireEvent.focus(archived);
    fireEvent.click(retry);
    expect(screen.queryByRole("button", RETRY)).toBeNull();
    expect(document.activeElement).toBe(archived);
    await act(async () => read.resolve({ profiles: [] }));
    expect(document.activeElement).toBe(archived);
  });

  it("abrir a tela com a lista em erro não leva o foco ao título", async () => {
    await renderFailed();
    expect(document.activeElement).toBe(document.body);
  });

  it("a releitura na volta da conexão não leva o foco ao título", async () => {
    server.list.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    server.workerAnswers.mockResolvedValue(false);
    render(<PaymentProfilesPage />);
    await screen.findByText(NOT_LOADED_TEXT);
    const read = pendingRead();
    act(() => server.onReturn?.());
    expect(server.list).toHaveBeenCalledTimes(2);
    await act(async () => read.resolve({ profiles: [] }));
    expect(
      await screen.findByText("Nenhuma forma de receber cadastrada.")
    ).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it("o título aceita o foco", async () => {
    await renderFailed();
    expect(title().getAttribute("tabindex")).toBe("-1");
  });
});
