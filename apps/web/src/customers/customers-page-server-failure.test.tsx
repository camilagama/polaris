// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { type CustomerFailure, customerErrorMessage } from "./customers-model";
import { CustomersPage } from "./customers-page";
import { toLocalCustomerRow } from "./local-customers";

const api = vi.hoisted(() => ({
  anonymizeForPrivacy: vi.fn(),
  archive: vi.fn(),
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
}));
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
const ANA_UPDATED = "Cliente “Ana Lima Souza” atualizado.";
const EDIT_ANA = /Editar Ana Lima/;

let rows: CustomerReadModel[] = [];

function moved(id: string, change: Partial<CustomerReadModel>) {
  const before = rows.find((row) => row.id === id);
  if (!before) {
    throw new Error("unknown customer");
  }
  const after = { ...before, ...change, version: before.version + 1 };
  rows = rows.map((row) => (row.id === id ? after : row));
  return { changed: true, customer: after };
}

const ARCHIVED = {
  archivedAt: "2026-11-01T12:00:00.000Z",
  status: "archived",
} as const;
const ACTIVE = { archivedAt: null, status: "active" } as const;

const failure = (code: string, status: number, reason?: string) =>
  Object.assign(new Error(code), {
    code,
    data: reason ? { reason } : undefined,
    status,
  });

const unavailable = () => failure("SERVICE_UNAVAILABLE", 503, "server_busy");

const serverList = ({ status }: { status: string }) =>
  Promise.resolve({ customers: rows.filter((row) => row.status === status) });

const syncNow = vi.fn<() => Promise<void>>();
let local: ReturnType<typeof toLocalCustomerRow>[] = [];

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
    Promise.resolve(moved(id, ARCHIVED))
  );
  api.restore.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(moved(id, ACTIVE))
  );
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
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

async function choose(user: User, item: string, name = "Ana Lima") {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

async function archive(user: User) {
  await choose(user, "Arquivar");
  await screen.findByText(ANA_ARCHIVED);
}

const undoButton = () => screen.queryByRole("button", { name: "Desfazer" });
const theUndo = () => screen.getByRole("button", { name: "Desfazer" });
const undoIsOn = () =>
  waitFor(() => expect(theUndo().getAttribute("aria-disabled")).toBeNull());

const editRow = () => screen.queryByRole("button", { name: EDIT_ANA });

/** How many times the screen went for the list: the server's, or the sync that precedes the device's copy. */
const reads = (usesCopy: boolean) =>
  usesCopy ? syncNow.mock.calls.length : api.list.mock.calls.length;

const settle = () => act(() => Promise.resolve());

const COPIES = [
  ["sem cópia no aparelho", false],
  ["com a cópia do aparelho", true],
] as const;

for (const [where, usesCopy] of COPIES) {
  describe(`Clientes: falha do servidor no Desfazer, ${where}`, () => {
    beforeEach(() => {
      if (usesCopy) {
        deviceCopy();
      }
    });

    it("gravou: a releitura traz o cliente ativo, saem o aviso e o botão, o erro fica com o foco", async () => {
      const cause = unavailable();
      const text = customerErrorMessage(cause, "restore");
      api.restore.mockImplementationOnce(({ id }: { id: string }) => {
        moved(id, ACTIVE);
        return Promise.reject(cause);
      });
      const user = renderPage();
      await archive(user);

      await user.click(theUndo());

      await waitFor(() => expect(undoButton()).toBeNull());
      expect(screen.queryByText(ANA_ARCHIVED)).toBeNull();
      expect(
        await screen.findByRole("button", { name: EDIT_ANA })
      ).toBeTruthy();
      const message = screen.getByRole("group", { name: text });
      await waitFor(() => expect(document.activeElement).toBe(message));
      expect(api.restore).toHaveBeenCalledTimes(1);
    });

    it("não gravou: o cliente segue arquivado, aviso e botão ficam e o segundo Desfazer restaura", async () => {
      api.restore.mockRejectedValueOnce(unavailable());
      const user = renderPage();
      await archive(user);
      const before = reads(usesCopy);

      await user.click(theUndo());

      await waitFor(() => expect(reads(usesCopy)).toBe(before + 1));
      await screen.findByRole("button", { name: "Editar Bia Souza" });
      expect(editRow()).toBeNull();
      expect(screen.getByText(ANA_ARCHIVED)).toBeTruthy();
      await undoIsOn();
      expect(api.restore).toHaveBeenCalledTimes(1);

      await user.click(theUndo());

      expect(await screen.findByText(ANA_RESTORED)).toBeTruthy();
      expect(api.restore).toHaveBeenCalledTimes(2);
    });
  });

  describe(`Clientes: falha do servidor no Arquivar, ${where}`, () => {
    beforeEach(() => {
      if (usesCopy) {
        deviceCopy();
      }
    });

    it("gravou: a lista relida já não mostra o cliente entre os ativos", async () => {
      api.archive.mockImplementationOnce(({ id }: { id: string }) => {
        moved(id, ARCHIVED);
        return Promise.reject(unavailable());
      });
      const user = renderPage();

      await choose(user, "Arquivar");

      await waitFor(() => expect(editRow()).toBeNull());
      expect(
        await screen.findByRole("button", { name: "Editar Bia Souza" })
      ).toBeTruthy();
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(api.archive).toHaveBeenCalledTimes(1);
    });
  });
}

const SERVER_FAILURES = [
  ["503 do Worker", unavailable()],
  ["503 da plataforma", failure("SERVICE_UNAVAILABLE", 503, "platform_cut")],
  ["500", failure("INTERNAL_SERVER_ERROR", 500)],
  ["504", failure("GATEWAY_TIMEOUT", 504)],
] as const;

const DEFINITE_REFUSALS = [
  ["sem permissão", failure("FORBIDDEN", 403)],
  [
    "o limite do plano",
    failure("FORBIDDEN", 403, "organization_plan_limit_reached"),
  ],
  ["dado inválido", failure("BAD_REQUEST", 400)],
  ["o cliente não existe", failure("NOT_FOUND", 404)],
  ["a sessão acabou", failure("UNAUTHORIZED", 401)],
] as const;

const LIFECYCLE: readonly {
  action: CustomerFailure;
  call: typeof api.archive;
  run: (user: User) => Promise<void>;
  start: CustomerReadModel;
}[] = [
  {
    action: "archive",
    call: api.archive,
    run: (user) => choose(user, "Arquivar"),
    start: ana,
  },
  {
    action: "restore",
    call: api.restore,
    run: (user) => choose(user, "Restaurar"),
    start: { ...ana, ...ARCHIVED },
  },
  {
    action: "anonymize",
    call: api.anonymizeForPrivacy,
    run: async (user) => {
      await choose(user, "Anonimizar…");
      await user.click(
        await screen.findByRole("button", {
          name: "Anonimizar definitivamente",
        })
      );
    },
    start: ana,
  },
];

for (const { action, call, run, start } of LIFECYCLE) {
  const open = async () => {
    rows = [start, bia];
    const user = renderPage();
    if (start.status === "archived") {
      await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
    }
    await screen.findByRole("button", { name: "Mais ações para Ana Lima" });
    return user;
  };

  describe(`Clientes: ${action} e a releitura da lista`, () => {
    for (const [when, cause] of SERVER_FAILURES) {
      it(`${when}: lê a lista uma vez e não repete a gravação`, async () => {
        call.mockRejectedValue(cause);
        const user = await open();
        const before = api.list.mock.calls.length;

        await run(user);

        expect((await screen.findByRole("alert")).textContent).toContain(
          customerErrorMessage(cause, action)
        );
        await waitFor(() => expect(api.list).toHaveBeenCalledTimes(before + 1));
        await settle();
        expect(api.list).toHaveBeenCalledTimes(before + 1);
        expect(call).toHaveBeenCalledTimes(1);
      });
    }

    for (const [when, cause] of DEFINITE_REFUSALS) {
      it(`${when}: não relê`, async () => {
        call.mockRejectedValue(cause);
        const user = await open();
        const before = api.list.mock.calls.length;

        await run(user);

        expect((await screen.findByRole("alert")).textContent).toContain(
          customerErrorMessage(cause, action)
        );
        await settle();
        expect(workerAnswers).not.toHaveBeenCalled();
        expect(api.list).toHaveBeenCalledTimes(before);
        expect(call).toHaveBeenCalledTimes(1);
      });
    }

    it("conflito de versão: relê uma vez só", async () => {
      call.mockRejectedValue(failure("CONFLICT", 409));
      const user = await open();
      const before = api.list.mock.calls.length;

      await run(user);

      await screen.findByRole("alert");
      await settle();
      expect(workerAnswers).not.toHaveBeenCalled();
      expect(api.list).toHaveBeenCalledTimes(before + 1);
      expect(call).toHaveBeenCalledTimes(1);
    });

    it("a releitura também falha: diz que não carregou e não lê em laço", async () => {
      call.mockRejectedValue(unavailable());
      const user = await open();
      const before = api.list.mock.calls.length;
      api.list.mockRejectedValue(unavailable());

      await run(user);

      expect(
        await screen.findByRole("button", { name: "Tentar novamente" })
      ).toBeTruthy();
      await settle();
      expect(api.list).toHaveBeenCalledTimes(before + 1);
      expect(call).toHaveBeenCalledTimes(1);
    });
  });
}

describe("Clientes: falha do servidor ao salvar", () => {
  async function editAndSave(user: User) {
    await user.click(await screen.findByRole("button", { name: EDIT_ANA }));
    const name = await screen.findByLabelText("Nome");
    await user.clear(name);
    await user.type(name, "Ana Lima Souza");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
  }

  const saveButton = () =>
    screen.getByRole("button", { name: "Salvar alterações" });

  const typedName = () =>
    (screen.getByLabelText("Nome") as HTMLInputElement).value;

  /** The first save answers 503; the list is read and the form is left as it was, ready to save again. */
  async function failFirstSave(user: User, usesCopy: boolean) {
    await screen.findByRole("button", { name: EDIT_ANA });
    const before = reads(usesCopy);

    await editAndSave(user);

    await waitFor(() => expect(reads(usesCopy)).toBe(before + 1));
    const dialog = screen.getByRole("dialog");
    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      customerErrorMessage(unavailable(), "save")
    );
    expect(typedName()).toBe("Ana Lima Souza");
    await waitFor(() =>
      expect(saveButton().hasAttribute("disabled")).toBe(false)
    );
    expect(api.update).toHaveBeenCalledTimes(1);
  }

  const sentVersion = (version: number) =>
    expect(api.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: version })
    );

  for (const [where, usesCopy] of COPIES) {
    it(`editar com 503 sem gravar, ${where}: relê, mantém a janela e o digitado, e o próximo Salvar manda a mesma versão`, async () => {
      if (usesCopy) {
        deviceCopy();
      }
      api.update.mockRejectedValueOnce(unavailable()).mockResolvedValue({
        changed: true,
        customer: { ...ana, name: "Ana Lima Souza", version: 4 },
      });
      const user = renderPage();
      await failFirstSave(user, usesCopy);

      await user.click(saveButton());

      expect(await screen.findByText(ANA_UPDATED)).toBeTruthy();
      expect(api.update).toHaveBeenCalledTimes(2);
      sentVersion(ana.version);
    });

    it(`editar com 503 que gravou, ${where}: o próximo Salvar manda a versão aberta, o conflito relê uma vez e o seguinte conclui`, async () => {
      if (usesCopy) {
        deviceCopy();
      }
      api.update
        .mockImplementationOnce(({ id }: { id: string }) => {
          moved(id, { name: "Ana Lima Souza" });
          return Promise.reject(unavailable());
        })
        .mockRejectedValueOnce(failure("CONFLICT", 409))
        .mockResolvedValue({
          changed: false,
          customer: { ...ana, name: "Ana Lima Souza", version: 4 },
        });
      const user = renderPage();
      await failFirstSave(user, usesCopy);
      const before = reads(usesCopy);

      await user.click(saveButton());

      await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
      sentVersion(ana.version);
      await waitFor(() =>
        expect(saveButton().hasAttribute("disabled")).toBe(false)
      );
      expect(reads(usesCopy)).toBe(before + 1);
      expect(typedName()).toBe("Ana Lima Souza");

      await user.click(saveButton());

      await waitFor(() => expect(api.update).toHaveBeenCalledTimes(3));
      sentVersion(ana.version + 1);
    });
  }

  it("com o Worker sem responder depois do 503, lê só quando a conexão volta, uma vez", async () => {
    workerAnswers.mockResolvedValue(false);
    api.archive.mockRejectedValue(unavailable());
    const user = renderPage();

    await choose(user, "Arquivar");

    await screen.findByRole("alert");
    await settle();
    expect(workerAnswers).toHaveBeenCalledTimes(1);
    expect(api.list).toHaveBeenCalledTimes(1);

    await act(async () => connection.onReturn());

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await act(async () => connection.onReturn());
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(api.archive).toHaveBeenCalledTimes(1);
  });

  it("editar com recusa definitiva: não relê e manda uma vez só", async () => {
    api.update.mockRejectedValue(failure("BAD_REQUEST", 400));
    const user = renderPage();
    await screen.findByRole("button", { name: EDIT_ANA });

    await editAndSave(user);

    await screen.findByRole("alert");
    await settle();
    expect(workerAnswers).not.toHaveBeenCalled();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.update).toHaveBeenCalledTimes(1);
  });

  async function createBia(user: User) {
    await user.click(
      await screen.findByRole("button", { name: "Novo cliente" })
    );
    await user.type(await screen.findByLabelText("Nome"), "Caio");
    await user.type(screen.getByLabelText("Telefone"), "11900000002");
    await user.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
  }

  it("cadastrar com 503: relê, a janela e o digitado ficam e o cadastro sai uma vez só", async () => {
    api.create.mockRejectedValue(unavailable());
    const user = renderPage();
    await screen.findByRole("button", { name: EDIT_ANA });

    await createBia(user);

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await settle();
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe(
      "Caio"
    );
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("conferência de repetidos com 503: nada foi gravado e a lista não é relida", async () => {
    api.findPossibleDuplicates.mockRejectedValue(unavailable());
    const user = renderPage();
    await screen.findByRole("button", { name: EDIT_ANA });

    await createBia(user);

    await screen.findByRole("alert");
    await settle();
    expect(workerAnswers).not.toHaveBeenCalled();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.create).not.toHaveBeenCalled();
  });
});
