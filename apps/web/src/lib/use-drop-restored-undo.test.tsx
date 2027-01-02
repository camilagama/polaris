// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomersPage } from "../customers/customers-page";
import { toLocalCustomerRow } from "../customers/local-customers";
import { StaticOrganizationProvider } from "./current-organization";
import { CHANGE_OUTCOME_UNKNOWN } from "./rpc-error";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
}));
const workerAnswers = vi.hoisted(() => vi.fn());
const importChunk = vi.hoisted(() => ({
  fail: (): void => undefined,
  waiting: Promise.resolve(),
}));
const device = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let current: null | Record<string, unknown> = null;
  return {
    get: () => current,
    set: (next: null | Record<string, unknown>) => {
      current = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock("./orpc", () => ({
  orpcClient: { customer: api },
}));
vi.mock("../offline/runtime/use-local-workspace", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useLocalWorkspace: () =>
      useSyncExternalStore(device.subscribe, device.get, device.get),
  };
});
vi.mock("./browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./browser-connection")>()),
  useConnectionOnline: () => true,
  workerAnswers: () => workerAnswers(),
}));
vi.mock("./read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../customers/customer-import/customer-import-dialog", async () => {
  await importChunk.waiting;
  throw new TypeError("Failed to fetch dynamically imported module");
});

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

function customer(id: string, name: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    email: null,
    id,
    name,
    notes: null,
    organizationId: ORGANIZATION.id,
    phone: "11900000001",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
    version: 3,
  };
}

const ana = customer("0199c2d0-0000-7000-8000-000000000071", "Ana Lima");
const bia = customer("0199c2d0-0000-7000-8000-000000000072", "Bia Souza");

const ANA_ARCHIVED = "Cliente “Ana Lima” arquivado.";
const ANA_RESTORED = "Cliente “Ana Lima” restaurado.";
const IMPORT_DID_NOT_OPEN = /Não foi possível abrir a importação/;

let rows: CustomerReadModel[] = [];

function moved(id: string, status: CustomerReadModel["status"]) {
  const before = rows.find((row) => row.id === id);
  if (!before) {
    throw new Error("unknown customer");
  }
  const after: CustomerReadModel = {
    ...before,
    archivedAt: status === "archived" ? "2026-11-01T12:00:00.000Z" : null,
    status,
    version: before.version + 1,
  };
  rows = rows.map((row) => (row.id === id ? after : row));
  return { changed: true, customer: after };
}

function editedElsewhere(id: string, name: string) {
  rows = rows.map((row) =>
    row.id === id ? { ...row, name, version: row.version + 1 } : row
  );
}

const serverList = ({ status }: { status: string }) =>
  Promise.resolve({ customers: rows.filter((row) => row.status === status) });

const lostAnswer = () => new TypeError("Failed to fetch");

const syncNow = vi.fn<() => Promise<void>>();
let local: ReturnType<typeof toLocalCustomerRow>[] = [];

function pull(): Promise<void> {
  local = rows.map(toLocalCustomerRow);
  return Promise.resolve();
}

function deviceCopy() {
  local = rows.map(toLocalCustomerRow);
  device.set({
    dataVersion: 0,
    online: true,
    runtime: {
      localDataChanged: () => device.set({ ...device.get() }),
      refreshCounts: () => Promise.resolve(),
      syncNow: () => syncNow(),
    },
    stores: {
      outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
      writer: {
        rows: () => Promise.resolve(local),
        upsert: (_collection: string, added: typeof local) => {
          local = [
            ...local.filter((row) => !added.some((next) => next.id === row.id)),
            ...added,
          ];
          return Promise.resolve();
        },
      },
    },
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  window.sessionStorage.clear();
  device.set(null);
  rows = [ana, bia];
  for (const mock of [...Object.values(api), syncNow, workerAnswers]) {
    mock.mockReset();
  }
  api.list.mockImplementation(serverList);
  api.archive.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(moved(id, "archived"))
  );
  api.restore.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(moved(id, "active"))
  );
  syncNow.mockImplementation(pull);
  workerAnswers.mockResolvedValue(true);
  importChunk.waiting = new Promise<void>((resolve) => {
    importChunk.fail = resolve;
  });
});

afterEach(cleanup);

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

async function archiveAna(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
  await screen.findByText(ANA_ARCHIVED);
}

const undoButton = () => screen.queryByRole("button", { name: "Desfazer" });

const theUndo = () => screen.getByRole("button", { name: "Desfazer" });

const theError = () => screen.findByText(CHANGE_OUTCOME_UNKNOWN);

describe("Desfazer sem resposta: quando o aviso de arquivado sai", () => {
  it("o cliente restaurado e já editado em outro aparelho também prova: saem o aviso e o botão", async () => {
    api.restore.mockImplementationOnce(({ id }: { id: string }) => {
      moved(id, "active");
      editedElsewhere(id, "Ana Lima Reis");
      return Promise.reject(lostAnswer());
    });
    const user = renderPage();
    await archiveAna(user);

    await user.click(theUndo());

    expect(
      await screen.findByRole("button", { name: "Editar Ana Lima Reis" })
    ).toBeTruthy();
    await waitFor(() => expect(undoButton()).toBeNull());
    expect(screen.queryByText(ANA_ARCHIVED)).toBeNull();
  });

  it("quem está digitando na busca continua nela quando o aviso sai", async () => {
    let release = (): void => undefined;
    workerAnswers.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          release = () => resolve(true);
        })
    );
    api.restore.mockImplementationOnce(({ id }: { id: string }) => {
      moved(id, "active");
      return Promise.reject(lostAnswer());
    });
    const user = renderPage();
    await archiveAna(user);
    await user.click(theUndo());
    await theError();
    const search = screen.getByRole("searchbox");
    await user.type(search, "Bia");
    expect(document.activeElement).toBe(search);

    await act(async () => release());

    await waitFor(() => expect(undoButton()).toBeNull());
    expect(document.activeElement).toBe(search);
  });

  it("a sincronização já tinha trazido o cliente ativo e a releitura falha: o aviso sai quando o erro chega", async () => {
    deviceCopy();
    let loseAnswer = (): void => undefined;
    api.restore.mockImplementationOnce(({ id }: { id: string }) => {
      moved(id, "active");
      return new Promise((_resolve, reject) => {
        loseAnswer = () => reject(lostAnswer());
      });
    });
    const user = renderPage();
    await archiveAna(user);
    await user.click(theUndo());
    await act(async () => {
      await pull();
      device.set({ ...device.get() });
    });
    expect(
      await screen.findByRole("button", { name: "Editar Ana Lima" })
    ).toBeTruthy();
    expect(screen.getByText(ANA_ARCHIVED)).toBeTruthy();
    syncNow.mockImplementation(() => Promise.reject(lostAnswer()));

    await act(async () => loseAnswer());

    expect(await theError()).toBeTruthy();
    await waitFor(() => expect(undoButton()).toBeNull());
    expect(screen.queryByText(ANA_ARCHIVED)).toBeNull();
  });

  it("um aviso sem Desfazer junto de um erro fica na tela, com a lista", async () => {
    let release = (): void => undefined;
    api.restore.mockImplementationOnce(
      ({ id }: { id: string }) =>
        new Promise((resolve) => {
          release = () => resolve(moved(id, "active"));
        })
    );
    const user = renderPage();
    await archiveAna(user);
    await user.click(theUndo());
    // asked after "Desfazer": an action made while the chunk downloads gives the import up, and it would not fail aloud
    await user.click(screen.getByRole("button", { name: "Importar planilha" }));
    await act(async () => release());
    await screen.findByText(ANA_RESTORED);
    expect(undoButton()).toBeNull();

    await act(async () => importChunk.fail());

    expect(await screen.findByText(IMPORT_DID_NOT_OPEN)).toBeTruthy();
    expect(screen.getByText(ANA_RESTORED)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Editar Bia Souza" })
    ).toBeTruthy();
  });
});
