// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";

const server = vi.hoisted(() => ({ archive: vi.fn(), list: vi.fn() }));

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: {
      archive: server.archive,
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

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const LOAD_ERROR = /Não foi possível carregar as formas de receber/;
const NOT_LOADED_TEXT =
  "As formas de receber não carregaram. Elas aparecem quando a conexão voltar.";

const MAQUININHA: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  rules: [
    {
      anticipationFee: NO_FEE,
      expectedSettlementDays: 1,
      id: "0199c2d0-0000-7000-8000-000000000002",
      installmentPlan: null,
      installments: null,
      method: "pix",
      processingFee: NO_FEE,
    },
  ],
  status: "active",
  updatedAt: AT,
  version: 1,
};

const serverError = { code: "INTERNAL_SERVER_ERROR" };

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

async function openPage() {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = await Promise.resolve(render(<PaymentProfilesPage />));
  });
  return view as ReturnType<typeof render>;
}

function holdNextRead() {
  let answer: (result: { profiles: PaymentProfileReadModel[] }) => void = () =>
    undefined;
  server.list.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  return () =>
    act(async () => {
      await Promise.resolve(answer({ profiles: [MAQUININHA] }));
    });
}

const loadingStatus = () => screen.queryByText("Carregando…");

describe("Formas de receber, o que a volta da conexão lê", () => {
  beforeEach(() => {
    server.list.mockReset();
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
  });

  it("com o erro do servidor e nada lido, a queda e volta lê uma vez e mostra a lista", async () => {
    server.list
      .mockRejectedValueOnce(serverError)
      .mockResolvedValue({ profiles: [MAQUININHA] });
    await openPage();
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();

    await dropAndReturn();

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Maquininha")).toBeTruthy();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("com o erro do servidor e sem queda, não lê sozinha", async () => {
    server.list.mockRejectedValue(serverError);
    const view = await openPage();

    await act(async () => {
      view.rerender(<PaymentProfilesPage />);
      await new Promise<void>((done) => setImmediate(done));
    });

    expect(server.list).toHaveBeenCalledTimes(1);
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
  });

  it("com a lista já lida e a releitura com erro, a queda e volta não lê de novo", async () => {
    server.list
      .mockResolvedValueOnce({ profiles: [MAQUININHA] })
      .mockRejectedValue(serverError);
    server.archive.mockResolvedValue({ changed: true, profile: MAQUININHA });
    const user = userEvent.setup();
    await openPage();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Maquininha" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Arquivar forma de receber Maquininha",
      })
    );
    expect(await screen.findByText(LOAD_ERROR)).toBeTruthy();

    await dropAndReturn();

    expect(server.list).toHaveBeenCalledTimes(2);
  });

  it("a releitura depois do erro do servidor mostra o carregamento no lugar do aviso", async () => {
    server.list.mockRejectedValueOnce(serverError);
    await openPage();
    const answer = holdNextRead();

    await dropAndReturn();

    expect(loadingStatus()).not.toBeNull();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    await answer();
    expect(screen.getByText("Maquininha")).toBeTruthy();
  });

  it("a releitura da lista que não carregou mostra o carregamento, não a frase da conexão", async () => {
    server.list.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await openPage();
    expect(screen.getByText(NOT_LOADED_TEXT)).toBeTruthy();
    const answer = holdNextRead();

    await dropAndReturn();

    expect(loadingStatus()).not.toBeNull();
    expect(screen.queryByText(NOT_LOADED_TEXT)).toBeNull();
    await answer();
    expect(screen.getByText("Maquininha")).toBeTruthy();
  });
});
