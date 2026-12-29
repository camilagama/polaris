// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
}));
const workerAnswers = vi.hoisted(() => vi.fn());
const connection = vi.hoisted(() => ({
  onReturn: (): void => undefined,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    connection.onReturn = onReturn;
    return true;
  },
  workerAnswers: () => workerAnswers(),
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

const EDIT_ANA = { name: /Editar Ana Lima/ };
const ANA_MENU = { name: "Mais ações para Ana Lima" };
const RETRY = { name: "Tentar novamente" };
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;

const title = () => screen.getByRole("heading", { name: "Clientes" });
const search = () => screen.getByRole("searchbox", { name: "Buscar cliente" });
const editAna = () => screen.getByRole("button", EDIT_ANA);

const noAnswer = () =>
  Object.assign(new Error("SERVICE_UNAVAILABLE"), {
    code: "SERVICE_UNAVAILABLE",
    status: 503,
  });

async function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", EDIT_ANA);
  return userEvent.setup();
}

type User = Awaited<ReturnType<typeof renderPage>>;

/** The next read of the list stays open: the skeleton is on screen until the test answers it. */
function holdNextRead() {
  let succeed: () => void = () => undefined;
  let refuse: () => void = () => undefined;
  api.list.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        succeed = () => resolve({ customers: [ana] });
        refuse = () => reject(new Error("falha"));
      })
  );
  return {
    fail: async () => {
      await act(async () => refuse());
      await screen.findByRole("button", RETRY);
    },
    succeed: async () => {
      await act(async () => succeed());
      // `hidden`: an open dialog takes the page out of the tree
      await screen.findByRole("button", { ...EDIT_ANA, hidden: true });
    },
  };
}

async function archiveAna(user: User) {
  await user.click(screen.getByRole("button", ANA_MENU));
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
}

/** A write got no answer and the Worker did not either: the list is read again when the connection returns. */
async function leaveArchiveInDoubt(user: User) {
  api.archive.mockRejectedValueOnce(noAnswer());
  await archiveAna(user);
  await waitFor(() => expect(workerAnswers).toHaveBeenCalled());
  await act(async () => undefined);
}

/** The same doubt left by a new customer, from the header: the person does not touch the list on the way. */
async function leaveCreationInDoubt(user: User) {
  api.create.mockRejectedValueOnce(noAnswer());
  workerAnswers.mockClear();
  await user.click(screen.getByRole("button", { name: "Novo cliente" }));
  await user.type(await screen.findByLabelText(NAME_LABEL), "Bia Souza");
  await user.type(screen.getByLabelText(PHONE_LABEL), "11977776666");
  await user.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
  await waitFor(() => expect(workerAnswers).toHaveBeenCalled());
  await act(async () => undefined);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function returnOfTheConnection() {
  await act(async () => connection.onReturn());
}

/** A click on the blank page: nothing holds the focus. */
function leaveEveryControl() {
  act(() => (document.activeElement as HTMLElement | null)?.blur());
  expect(document.activeElement).toBe(document.body);
}

beforeEach(() => {
  window.history.replaceState(null, "", "/customers");
  for (const mock of [...Object.values(api), workerAnswers]) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ customers: [ana] });
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  workerAnswers.mockResolvedValue(false);
});

afterEach(cleanup);

describe("Clientes: o foco quando a lista é relida", () => {
  it("vai do botão da linha para o título quando o esqueleto entra, e fica lá", async () => {
    const user = await renderPage();
    await leaveArchiveInDoubt(user);
    act(() => editAna().focus());
    const read = holdNextRead();

    await returnOfTheConnection();

    expect(screen.queryByRole("button", EDIT_ANA)).toBeNull();
    expect(document.activeElement).toBe(title());
    await read.succeed();
    expect(document.activeElement).toBe(title());
  });

  it("não se move se a pessoa está na busca", async () => {
    const user = await renderPage();
    await leaveArchiveInDoubt(user);
    act(() => editAna().focus());
    act(() => search().focus());
    const read = holdNextRead();

    await returnOfTheConnection();
    expect(document.activeElement).toBe(search());
    await read.succeed();

    expect(document.activeElement).toBe(search());
  });

  it("não se move se a pessoa está no filtro", async () => {
    const user = await renderPage();
    await leaveArchiveInDoubt(user);
    act(() => editAna().focus());
    const filter = screen.getByRole("tab", { name: "Ativos" });
    act(() => filter.focus());
    const read = holdNextRead();

    await returnOfTheConnection();
    expect(document.activeElement).toBe(filter);
    await read.succeed();

    expect(document.activeElement).toBe(filter);
  });

  it("não se move se a pessoa está na janela de novo cliente", async () => {
    const user = await renderPage();
    await leaveArchiveInDoubt(user);
    act(() => editAna().focus());
    await user.click(screen.getByRole("button", { name: "Novo cliente" }));
    const name = await screen.findByLabelText(NAME_LABEL);
    act(() => name.focus());
    const read = holdNextRead();

    await returnOfTheConnection();
    expect(document.activeElement).toBe(name);
    await read.succeed();

    expect(document.activeElement).toBe(name);
  });

  it("não leva o foco, numa falha posterior, de quem não voltou à lista", async () => {
    const user = await renderPage();
    await leaveArchiveInDoubt(user);
    act(() => editAna().focus());
    const first = holdNextRead();
    await returnOfTheConnection();
    await first.succeed();

    await leaveCreationInDoubt(user);
    leaveEveryControl();
    const later = holdNextRead();
    await returnOfTheConnection();
    await later.fail();

    expect(document.activeElement).toBe(document.body);
  });
});

describe("Clientes: o foco quando a ação em curso relê a lista", () => {
  it("fica com o aviso, sem passar pelo título", async () => {
    const user = await renderPage();
    api.archive.mockResolvedValue({ changed: true, customer: ana });
    const read = holdNextRead();
    const focusTitle = vi.spyOn(title(), "focus");

    await archiveAna(user);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    expect(focusTitle).not.toHaveBeenCalled();
    await read.succeed();

    const notice = screen.getByText("Cliente “Ana Lima” arquivado.");
    await waitFor(() =>
      expect(document.activeElement?.contains(notice)).toBe(true)
    );
    expect(focusTitle).not.toHaveBeenCalled();
  });

  it("não deixa a marca quando a ação é recusada e a lista é relida", async () => {
    const user = await renderPage();
    api.archive.mockRejectedValueOnce(
      Object.assign(new Error("CONFLICT"), { code: "CONFLICT", status: 409 })
    );
    const read = holdNextRead();
    await archiveAna(user);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await read.succeed();

    await leaveCreationInDoubt(user);
    leaveEveryControl();
    const later = holdNextRead();
    await returnOfTheConnection();
    await later.fail();

    expect(document.activeElement).toBe(document.body);
  });

  it("não deixa a marca da linha para uma falha posterior", async () => {
    const user = await renderPage();
    api.archive.mockResolvedValueOnce({ changed: true, customer: ana });
    const read = holdNextRead();
    await archiveAna(user);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await read.succeed();

    await leaveCreationInDoubt(user);
    leaveEveryControl();
    const later = holdNextRead();
    await returnOfTheConnection();
    await later.fail();

    expect(document.activeElement).toBe(document.body);
  });
});
