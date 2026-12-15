// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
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
      archive: server.archive,
      create: server.create,
      list: server.list,
      restore: server.restore,
      update: server.update,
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
const NAME_FIELD = "Nome da forma de receber";
const LOADING = /Carregando/;
const CONFLICT = { code: "CONFLICT" };
const noAnswer = () => new TypeError("Failed to fetch");

const maquininha: PaymentProfileReadModel = {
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

/** A command whose answer the test holds, to deliver it when the screen is already gone. */
function deferred() {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

/** Empties the queue of promises: a read that a late step would still start has started by now. */
async function drainPromises() {
  await act(() =>
    Array.from({ length: 10 }).reduce<Promise<void>>(
      (chain) => chain.then(() => undefined),
      Promise.resolve()
    )
  );
}

async function openEdit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Maquininha" })
  );
  await user.click(
    await screen.findByRole("menuitem", {
      name: "Editar forma de receber Maquininha",
    })
  );
  fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
    target: { value: "Maquininha da loja" },
  });
}

describe("Formas de receber, a resposta que chega depois de sair da tela", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ profiles: [maquininha] });
    server.workerAnswers.mockResolvedValue(true);
  });
  afterEach(cleanup);

  it("salvar e sair antes da resposta: a resposta não lê a lista de novo", async () => {
    const user = userEvent.setup();
    const answer = deferred();
    server.update.mockReturnValue(answer.promise);
    const { unmount } = render(<PaymentProfilesPage />);
    await openEdit(user);
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(server.update).toHaveBeenCalledTimes(1));
    expect(server.list).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      answer.resolve({});
      await answer.promise;
    });

    expect(server.update).toHaveBeenCalledTimes(1);
    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("arquivar e sair antes da resposta: a resposta não lê a lista de novo", async () => {
    const user = userEvent.setup();
    const answer = deferred();
    server.archive.mockReturnValue(answer.promise);
    const { unmount } = render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Maquininha" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Arquivar forma de receber Maquininha",
      })
    );
    await waitFor(() => expect(server.archive).toHaveBeenCalledTimes(1));
    expect(server.list).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      answer.resolve({});
      await answer.promise;
    });

    expect(server.archive).toHaveBeenCalledTimes(1);
    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("restaurar e sair antes da resposta: a resposta não lê a lista de novo", async () => {
    const user = userEvent.setup();
    const archived = { ...maquininha, archivedAt: AT, status: "archived" };
    server.list.mockResolvedValue({ profiles: [archived] });
    const answer = deferred();
    server.restore.mockReturnValue(answer.promise);
    const { unmount } = render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("checkbox", { name: "Incluir arquivados" })
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Restaurar forma de receber Maquininha",
      })
    );
    await waitFor(() => expect(server.restore).toHaveBeenCalledTimes(1));

    unmount();
    await act(async () => {
      answer.resolve({});
      await answer.promise;
    });

    expect(server.restore).toHaveBeenCalledTimes(1);
    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("com a tela aberta, salvar relê a lista uma vez", async () => {
    const user = userEvent.setup();
    server.update.mockResolvedValue({});
    render(<PaymentProfilesPage />);
    await openEdit(user);
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());
    await drainPromises();
    expect(server.list).toHaveBeenCalledTimes(2);
  });

  it("com a tela aberta, arquivar relê a lista uma vez", async () => {
    const user = userEvent.setup();
    server.archive.mockResolvedValue({});
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Maquininha" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Arquivar forma de receber Maquininha",
      })
    );

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await drainPromises();
    expect(server.list).toHaveBeenCalledTimes(2);
  });

  it("com a tela aberta, restaurar relê a lista uma vez", async () => {
    const user = userEvent.setup();
    const archived = { ...maquininha, archivedAt: AT, status: "archived" };
    server.list.mockResolvedValue({ profiles: [archived] });
    server.restore.mockResolvedValue({});
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("checkbox", { name: "Incluir arquivados" })
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Restaurar forma de receber Maquininha",
      })
    );

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await drainPromises();
    expect(server.restore).toHaveBeenCalledTimes(1);
    expect(server.list).toHaveBeenCalledTimes(2);
  });

  it("salvar, sair e a resposta vir cortada pela conexão: não pergunta ao servidor nem lê a lista", async () => {
    const user = userEvent.setup();
    const answer = deferred();
    server.update.mockReturnValue(answer.promise);
    const { unmount } = render(<PaymentProfilesPage />);
    await openEdit(user);
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(server.update).toHaveBeenCalledTimes(1));
    expect(server.list).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      answer.reject(noAnswer());
      await answer.promise.catch(() => undefined);
    });
    await drainPromises();

    expect(server.update).toHaveBeenCalledTimes(1);
    expect(server.workerAnswers).not.toHaveBeenCalled();
    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("com a tela aberta, a mesma resposta cortada pergunta ao servidor e relê a lista uma vez", async () => {
    const user = userEvent.setup();
    server.update.mockRejectedValue(noAnswer());
    render(<PaymentProfilesPage />);
    await openEdit(user);
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await drainPromises();
    expect(server.update).toHaveBeenCalledTimes(1);
    expect(server.workerAnswers).toHaveBeenCalledTimes(1);
    expect(server.list).toHaveBeenCalledTimes(2);
  });

  it("salvar, sair e o conflito de versão chegar depois: nenhuma leitura a mais", async () => {
    const user = userEvent.setup();
    const answer = deferred();
    server.update.mockReturnValue(answer.promise);
    const { unmount } = render(<PaymentProfilesPage />);
    await openEdit(user);
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(server.update).toHaveBeenCalledTimes(1));
    expect(server.list).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      answer.reject(CONFLICT);
      await answer.promise.catch(() => undefined);
    });
    await drainPromises();

    expect(server.update).toHaveBeenCalledTimes(1);
    expect(server.workerAnswers).not.toHaveBeenCalled();
    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("dentro de StrictMode (montagem dupla) a lista aparece e não fica em carregando", async () => {
    render(
      <StrictMode>
        <PaymentProfilesPage />
      </StrictMode>
    );

    expect(await screen.findByText("Maquininha")).toBeTruthy();
    expect(screen.queryByText(LOADING)).toBeNull();
  });
});
