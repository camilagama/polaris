// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";
import { toLocalCustomerRow } from "./local-customers";

const api = vi.hoisted(() => ({ archive: vi.fn(), list: vi.fn() }));
const workerAnswers = vi.hoisted(() => vi.fn());
const connection = vi.hoisted(() => ({
  onReturn: (): void => undefined,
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

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../offline/runtime/use-local-workspace", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useLocalWorkspace: () =>
      useSyncExternalStore(device.subscribe, device.get, device.get),
  };
});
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
const RETRY = { name: "Tentar novamente" };

const title = () => screen.getByRole("heading", { name: "Clientes" });
const search = () => screen.getByRole("searchbox", { name: "Buscar cliente" });
const editAna = () => screen.getByRole("button", EDIT_ANA);

async function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", EDIT_ANA);
  return userEvent.setup();
}

interface FailingRead {
  fail: () => Promise<void>;
  /** Starts the read that will fail; the rows are still on screen until then. */
  start: () => Promise<void>;
}

/** A write got no answer and the Worker did not either: the list is read again when the connection returns. */
async function serverRead(): Promise<FailingRead> {
  api.archive.mockRejectedValue(
    Object.assign(new Error("SERVICE_UNAVAILABLE"), {
      code: "SERVICE_UNAVAILABLE",
      status: 503,
    })
  );
  workerAnswers.mockResolvedValue(false);
  const user = await renderPage();
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Ana Lima" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
  await waitFor(() => expect(workerAnswers).toHaveBeenCalled());
  await act(async () => undefined);
  let reject: () => void = () => undefined;
  api.list.mockImplementationOnce(
    () =>
      new Promise((_, refuse) => {
        reject = () => refuse(new Error("falha"));
      })
  );
  return {
    fail: async () => {
      await act(async () => reject());
      await screen.findByRole("button", RETRY);
    },
    start: async () => {
      await act(async () => connection.onReturn());
    },
  };
}

/** The device's copy changed and reading it fails: the rows are on screen until then. */
async function deviceRead(): Promise<FailingRead> {
  const rows = vi.fn(() => Promise.resolve([toLocalCustomerRow(ana)]));
  const workspace = {
    online: true,
    runtime: {
      localDataChanged: () => device.set({ ...device.get() }),
      refreshCounts: () => Promise.resolve(),
    },
    stores: {
      outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
      writer: { rows },
    },
  };
  device.set(workspace);
  await renderPage();
  let reject: () => void = () => undefined;
  rows.mockImplementationOnce(
    () =>
      new Promise((_, refuse) => {
        reject = () => refuse(new Error("falha"));
      })
  );
  return {
    fail: async () => {
      await act(async () => reject());
      await screen.findByRole("button", RETRY);
    },
    start: async () => {
      await act(async () => device.set({ ...workspace }));
    },
  };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/customers");
  device.set(null);
  for (const mock of [api.archive, api.list, workerAnswers]) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ customers: [ana] });
});

afterEach(cleanup);

const COPIES = [
  ["sem cópia no aparelho", serverRead],
  ["com a cópia do aparelho", deviceRead],
] as const;

for (const [where, setUp] of COPIES) {
  describe(`Clientes: o foco quando a lista sai por falha de leitura, ${where}`, () => {
    it("vai do botão da linha para o título", async () => {
      const read = await setUp();
      act(() => editAna().focus());

      await read.start();
      await read.fail();

      expect(document.activeElement).toBe(title());
    });

    it("volta ao título depois de 'Tentar novamente' que dá certo", async () => {
      const read = await setUp();
      act(() => editAna().focus());
      await read.start();
      await read.fail();
      expect(document.activeElement).toBe(title());
      const user = userEvent.setup();

      await user.click(screen.getByRole("button", RETRY));
      await screen.findByRole("button", EDIT_ANA);

      expect(document.activeElement).toBe(title());
    });

    it("não se move se a pessoa já está na busca", async () => {
      const read = await setUp();
      act(() => editAna().focus());

      // on the server list the rows are already gone when the person moves: no blur of theirs says so
      await read.start();
      act(() => search().focus());
      await read.fail();

      expect(document.activeElement).toBe(search());
    });

    it("não se move se a pessoa saiu da lista sem ir a outro controle", async () => {
      const read = await setUp();
      act(() => editAna().focus());
      act(() => editAna().blur());

      await read.start();
      await read.fail();

      expect(document.activeElement).toBe(document.body);
    });
  });
}
