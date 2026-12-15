// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      findPossibleDuplicates: api.findPossibleDuplicates,
      list: api.list,
      update: api.update,
    },
  },
}));
const connection = vi.hoisted(() => ({
  onReturn: { current: (): void => undefined },
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    connection.onReturn.current = onReturn;
    return true;
  },
  workerAnswers: connection.workerAnswers,
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const ana: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000071",
  name: "Ana Lima",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};
const anaNewer: CustomerReadModel = { ...ana, version: 5 };

const EDIT_ROW = /Editar Ana Lima/;
const SAVE = "Salvar alterações";
const UPDATED_LIST = "A lista foi atualizada.";
const UNREAD_TEXT =
  "Os dados do cliente mudaram em outro lugar. Atualize a lista e tente novamente.";
const CUT_TEXT = /não sabemos se/i;

const conflict = () =>
  Object.assign(new Error("version_conflict"), {
    code: "CONFLICT",
    data: { reason: "version_conflict" },
    status: 409,
  });
const cut = () => new TypeError("Failed to fetch");

interface Deferred<T> {
  promise: Promise<T>;
  reject: (reason: unknown) => void;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, reject, resolve };
}

function renderPage() {
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  connection.workerAnswers.mockReset();
  connection.workerAnswers.mockResolvedValue(false);
});

afterEach(cleanup);

async function openEdit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
  const name = await screen.findByLabelText("Nome");
  await user.clear(name);
  await user.type(name, "Ana Lima Souza");
}

/** A save whose answer the connection cut leaves the list marked as stale until the connection returns. */
async function saveCut(user: ReturnType<typeof userEvent.setup>) {
  api.update.mockRejectedValueOnce(cut());
  await user.click(screen.getByRole("button", { name: SAVE }));
  expect((await screen.findByRole("alert")).textContent).toMatch(CUT_TEXT);
  await waitFor(() => expect(connection.workerAnswers).toHaveBeenCalled());
  await inAct(() => undefined);
}

/** The next save is refused for a stale version: its reread of the list is the pending read `pending` answers. */
async function saveConflict(
  user: ReturnType<typeof userEvent.setup>,
  pending: Deferred<{ customers: CustomerReadModel[] }>
) {
  api.update.mockRejectedValueOnce(conflict());
  api.list.mockReturnValueOnce(pending.promise);
  const readsBefore = api.list.mock.calls.length;
  await user.click(screen.getByRole("button", { name: SAVE }));
  await waitFor(() => expect(api.list.mock.calls.length).toBe(readsBefore + 1));
}

async function inAct(run: () => void) {
  await act(async () => {
    run();
    await Promise.resolve();
  });
}

function connectionReturns() {
  act(() => connection.onReturn.current());
}

async function dismissWithEscape(user: ReturnType<typeof userEvent.setup>) {
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByLabelText("Nome")).toBeNull());
}

describe("a releitura do CONFLICT ultrapassada pela volta da conexão", () => {
  it("a mais nova falha e a primeira responde bem: não diz que a lista foi atualizada e pede para atualizar", async () => {
    api.list.mockResolvedValueOnce({ customers: [ana] });
    const user = userEvent.setup();
    renderPage();
    await openEdit(user);
    await saveCut(user);
    const first = deferred<{ customers: CustomerReadModel[] }>();
    await saveConflict(user, first);

    api.list.mockRejectedValueOnce(new Error("leitura falhou"));
    connectionReturns();
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    await inAct(() => first.resolve({ customers: [anaNewer] }));

    await waitFor(() =>
      expect(document.body.textContent).toContain(UNREAD_TEXT)
    );
    expect(document.body.textContent).not.toContain(UPDATED_LIST);
  });

  it("depois dela, salvar de novo envia a versão com que o formulário abriu", async () => {
    api.list.mockResolvedValueOnce({ customers: [ana] });
    const user = userEvent.setup();
    renderPage();
    await openEdit(user);
    await saveCut(user);
    const first = deferred<{ customers: CustomerReadModel[] }>();
    await saveConflict(user, first);
    api.list.mockRejectedValueOnce(new Error("leitura falhou"));
    connectionReturns();
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    await inAct(() => first.resolve({ customers: [anaNewer] }));
    await waitFor(() =>
      expect(document.body.textContent).toContain(UNREAD_TEXT)
    );

    api.update.mockRejectedValueOnce(conflict());
    api.list.mockRejectedValue(new Error("leitura falhou"));
    await user.click(screen.getByRole("button", { name: SAVE }));

    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(3));
    expect(api.update.mock.calls[2]?.[0]).toMatchObject({
      expectedVersion: ana.version,
    });
  });

  it("depois dela, uma lista lida de novo com outra versão do cliente não passa a ser a versão enviada ao salvar o mesmo formulário", async () => {
    api.list.mockResolvedValueOnce({ customers: [ana] });
    const user = userEvent.setup();
    renderPage();
    await openEdit(user);
    await saveCut(user);
    const first = deferred<{ customers: CustomerReadModel[] }>();
    await saveConflict(user, first);
    api.list.mockRejectedValueOnce(new Error("leitura falhou"));
    connectionReturns();
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    await inAct(() => first.resolve({ customers: [anaNewer] }));
    await waitFor(() =>
      expect(document.body.textContent).toContain(UNREAD_TEXT)
    );
    await dismissWithEscape(user);
    api.list.mockResolvedValueOnce({ customers: [anaNewer] });
    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
    expect((await screen.findByLabelText<HTMLInputElement>("Nome")).value).toBe(
      "Ana Lima Souza"
    );

    api.update.mockRejectedValueOnce(conflict());
    api.list.mockRejectedValue(new Error("leitura falhou"));
    await user.click(screen.getByRole("button", { name: SAVE }));

    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(3));
    expect(api.update.mock.calls[2]?.[0]).toMatchObject({
      expectedVersion: ana.version,
    });
  });

  it("a primeira falha e a mais nova responde bem: a frase completa aparece e a próxima gravação leva a versão da lista", async () => {
    api.list.mockResolvedValueOnce({ customers: [ana] });
    const user = userEvent.setup();
    renderPage();
    await openEdit(user);
    await saveCut(user);
    const first = deferred<{ customers: CustomerReadModel[] }>();
    await saveConflict(user, first);

    api.list.mockResolvedValueOnce({ customers: [anaNewer] });
    connectionReturns();
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    await inAct(() => undefined);
    await inAct(() => first.reject(new Error("leitura falhou")));

    await waitFor(() =>
      expect(document.body.textContent).toContain(UPDATED_LIST)
    );
    expect(document.body.textContent).not.toContain(UNREAD_TEXT);

    api.update.mockRejectedValueOnce(conflict());
    api.list.mockResolvedValue({ customers: [anaNewer] });
    await user.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(3));
    expect(api.update.mock.calls[2]?.[0]).toMatchObject({
      expectedVersion: anaNewer.version,
    });
  });

  it("a página desmontada com a releitura pendente termina sem erro solto nem outra leitura", async () => {
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    api.list.mockResolvedValueOnce({ customers: [ana] });
    const user = userEvent.setup();
    const view = renderPage();
    await openEdit(user);
    const pending = deferred<{ customers: CustomerReadModel[] }>();
    await saveConflict(user, pending);

    view.unmount();
    await inAct(() => pending.resolve({ customers: [anaNewer] }));
    await inAct(() => undefined);

    expect(api.list).toHaveBeenCalledTimes(2);
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe("a releitura da lista depois de um corte, ultrapassada pela troca de aba", () => {
  /** The save is cut, the Worker still answers and the list is read again: that read stays pending (the form is closed, the tabs are free). */
  async function startRereadAfterCut() {
    api.list.mockResolvedValueOnce({ customers: [ana] });
    const user = userEvent.setup();
    renderPage();
    await openEdit(user);
    const afterCut = deferred<{ customers: CustomerReadModel[] }>();
    api.update.mockRejectedValueOnce(cut());
    connection.workerAnswers.mockResolvedValueOnce(true);
    api.list.mockReturnValueOnce(afterCut.promise);
    await user.click(screen.getByRole("button", { name: SAVE }));
    expect((await screen.findByRole("alert")).textContent).toMatch(CUT_TEXT);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByLabelText("Nome")).toBeNull());
    return { afterCut, user };
  }

  async function settleReturnedConnection() {
    connectionReturns();
    await inAct(() => undefined);
    await inAct(() => undefined);
  }

  it("a leitura da nova aba já começou: a antiga espera por ela e a lista não fica marcada como desatualizada", async () => {
    const { afterCut, user } = await startRereadAfterCut();
    const archived = deferred<{ customers: CustomerReadModel[] }>();
    api.list.mockReturnValueOnce(archived.promise);
    await user.click(screen.getByRole("tab", { name: "Arquivados" }));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));

    await inAct(() => afterCut.resolve({ customers: [ana] }));
    await inAct(() => archived.resolve({ customers: [] }));
    await settleReturnedConnection();

    expect(api.list).toHaveBeenCalledTimes(3);
  });
});
