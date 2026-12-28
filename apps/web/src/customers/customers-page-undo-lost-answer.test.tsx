// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CHANGE_OUTCOME_UNKNOWN } from "../lib/rpc-error";
import { CustomersPage } from "./customers-page";
import { toLocalCustomerRow } from "./local-customers";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
}));
const workerAnswers = vi.hoisted(() => vi.fn());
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

vi.mock("../lib/orpc", () => ({
  orpcClient: { customer: api },
}));
vi.mock("../offline/runtime/use-local-workspace", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useLocalWorkspace: () =>
      useSyncExternalStore(device.subscribe, device.get, device.get),
  };
});
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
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
const BIA_ARCHIVED = "Cliente “Bia Souza” arquivado.";
const EDIT_ANA = /Editar Ana Lima/;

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

const serverList = ({ status }: { status: string }) =>
  Promise.resolve({ customers: rows.filter((row) => row.status === status) });

const lostAnswer = () => new TypeError("Failed to fetch");

function restoreSavedAnswerLost() {
  api.restore.mockImplementationOnce(({ id }: { id: string }) => {
    moved(id, "active");
    return Promise.reject(lostAnswer());
  });
}

function restoreNeverArrives() {
  api.restore.mockImplementationOnce(() => Promise.reject(lostAnswer()));
}

const syncNow = vi.fn<() => Promise<void>>();
let local: ReturnType<typeof toLocalCustomerRow>[] = [];

function deviceCopy() {
  local = rows.map(toLocalCustomerRow);
  const workspace = {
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
  };
  device.set(workspace);
}

function pull(): Promise<void> {
  local = rows.map(toLocalCustomerRow);
  return Promise.resolve();
}

beforeEach(() => {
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

async function archive(user: User, name = "Ana Lima") {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
  await screen.findByText(`Cliente “${name}” arquivado.`);
}

const undoButton = () => screen.queryByRole("button", { name: "Desfazer" });

const theUndo = () => screen.getByRole("button", { name: "Desfazer" });

const undoIsOn = () =>
  waitFor(() => expect(theUndo().getAttribute("aria-disabled")).toBeNull());

const theError = () => screen.findByText(CHANGE_OUTCOME_UNKNOWN);

function holdTheWorkerCheck() {
  let release = (): void => undefined;
  workerAnswers.mockImplementationOnce(
    () =>
      new Promise<boolean>((resolve) => {
        release = () => resolve(true);
      })
  );
  return () => act(async () => release());
}

const COPIES = [
  ["sem cópia no aparelho", false],
  ["com a cópia do aparelho", true],
] as const;

for (const [where, usesCopy] of COPIES) {
  describe(`Clientes: resposta perdida do Desfazer, ${where}`, () => {
    beforeEach(() => {
      if (usesCopy) {
        deviceCopy();
      }
    });

    it("gravou: a releitura traz o cliente ativo, saem o aviso e o botão, o erro fica com o foco", async () => {
      restoreSavedAnswerLost();
      const user = renderPage();
      await archive(user);

      await user.click(theUndo());

      expect(
        await screen.findByRole("button", { name: EDIT_ANA })
      ).toBeTruthy();
      await waitFor(() => expect(undoButton()).toBeNull());
      expect(screen.queryByText(ANA_ARCHIVED)).toBeNull();
      expect(await theError()).toBeTruthy();
      const message = screen.getByRole("group", {
        name: CHANGE_OUTCOME_UNKNOWN,
      });
      await waitFor(() => expect(document.activeElement).toBe(message));
    });

    it("o foco que estava no Desfazer vai para a mensagem quando o botão sai", async () => {
      restoreSavedAnswerLost();
      const release = holdTheWorkerCheck();
      const user = renderPage();
      await archive(user);
      await user.click(theUndo());
      await theError();
      await undoIsOn();
      theUndo().focus();
      expect(document.activeElement).toBe(theUndo());

      await release();

      await waitFor(() => expect(undoButton()).toBeNull());
      const message = screen.getByRole("group", {
        name: CHANGE_OUTCOME_UNKNOWN,
      });
      await waitFor(() => expect(document.activeElement).toBe(message));
    });

    it("não gravou: o cliente segue arquivado, aviso e botão ficam e a nova tentativa restaura", async () => {
      restoreNeverArrives();
      const user = renderPage();
      await archive(user);

      await user.click(theUndo());

      expect(await theError()).toBeTruthy();
      await waitFor(() => expect(workerAnswers).toHaveBeenCalled());
      await screen.findByRole("button", { name: "Editar Bia Souza" });
      expect(screen.getByText(ANA_ARCHIVED)).toBeTruthy();
      await undoIsOn();

      await user.click(theUndo());

      expect(await screen.findByText(ANA_RESTORED)).toBeTruthy();
      expect(api.restore).toHaveBeenCalledTimes(2);
    });

    it("a releitura falha: aviso e botão ficam e a nova tentativa restaura", async () => {
      restoreNeverArrives();
      const user = renderPage();
      await archive(user);
      syncNow.mockImplementation(() => Promise.reject(lostAnswer()));
      api.list.mockImplementation(() => Promise.reject(lostAnswer()));

      await user.click(theUndo());

      expect(await theError()).toBeTruthy();
      await waitFor(() =>
        expect(usesCopy ? syncNow : workerAnswers).toHaveBeenCalled()
      );
      expect(screen.getByText(ANA_ARCHIVED)).toBeTruthy();
      await undoIsOn();
      syncNow.mockImplementation(pull);
      api.list.mockImplementation(serverList);

      await user.click(theUndo());

      expect(await screen.findByText(ANA_RESTORED)).toBeTruthy();
      expect(api.restore).toHaveBeenCalledTimes(2);
    });

    it("o aviso de outra ação feita antes de a releitura chegar permanece", async () => {
      restoreNeverArrives();
      const release = holdTheWorkerCheck();
      const user = renderPage();
      await archive(user);
      await user.click(theUndo());
      await theError();
      await archive(user, "Bia Souza");
      moved(ana.id, "active");
      expect(screen.queryByRole("button", { name: EDIT_ANA })).toBeNull();

      await release();

      expect(
        await screen.findByRole("button", { name: EDIT_ANA })
      ).toBeTruthy();
      expect(screen.getByText(BIA_ARCHIVED)).toBeTruthy();
      expect(theUndo()).toBeTruthy();
    });

    it("o item de outra ação lido ativo não tira o aviso deste, que também falhou", async () => {
      restoreNeverArrives();
      restoreNeverArrives();
      const release = holdTheWorkerCheck();
      const user = renderPage();
      await archive(user);
      await user.click(theUndo());
      await theError();
      await archive(user, "Bia Souza");
      moved(ana.id, "active");
      await user.click(theUndo());
      await theError();

      await release();

      expect(
        await screen.findByRole("button", { name: EDIT_ANA })
      ).toBeTruthy();
      expect(screen.getByText(BIA_ARCHIVED)).toBeTruthy();
      expect(theUndo()).toBeTruthy();
    });

    it("a busca que esconde o cliente não esconde a prova de que ele está ativo", async () => {
      restoreSavedAnswerLost();
      const user = renderPage();
      await archive(user);
      await user.type(screen.getByRole("searchbox"), "Bia");

      await user.click(theUndo());

      await theError();
      await waitFor(() => expect(undoButton()).toBeNull());
      expect(screen.queryByRole("button", { name: EDIT_ANA })).toBeNull();
    });

    it("cliente só ausente da lista pela busca, sem ter sido restaurado, mantém o aviso", async () => {
      restoreNeverArrives();
      const user = renderPage();
      await archive(user);
      await user.type(screen.getByRole("searchbox"), "ninguém");

      await user.click(theUndo());

      await theError();
      await waitFor(() => expect(workerAnswers).toHaveBeenCalled());
      await undoIsOn();
      expect(screen.getByText(ANA_ARCHIVED)).toBeTruthy();
    });
  });
}

describe("Clientes: sincronização que chega antes da resposta do Desfazer", () => {
  it("com o envio em andamento o aviso fica, até a resposta", async () => {
    deviceCopy();
    let answer = (): void => undefined;
    api.restore.mockImplementationOnce(({ id }: { id: string }) => {
      const restored = moved(id, "active");
      return new Promise((resolve) => {
        answer = () => resolve(restored);
      });
    });
    const user = renderPage();
    await archive(user);
    await user.click(theUndo());

    await act(async () => {
      await pull();
      device.set({ ...device.get() });
    });

    expect(await screen.findByRole("button", { name: EDIT_ANA })).toBeTruthy();
    expect(screen.getByText(ANA_ARCHIVED)).toBeTruthy();
    expect(theUndo()).toBeTruthy();
    await act(async () => answer());
    expect(await screen.findByText(ANA_RESTORED)).toBeTruthy();
  });
});
