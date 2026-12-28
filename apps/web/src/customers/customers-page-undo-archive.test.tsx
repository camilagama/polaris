// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CHANGE_OUTCOME_UNKNOWN } from "../lib/rpc-error";
import { toLocalCustomerRow } from "./local-customers";
import { customerErrorMessage } from "./customers-model";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  anonymizeForPrivacy: vi.fn(),
  archive: vi.fn(),
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
}));
const device = vi.hoisted(() => ({
  workspace: null as null | Record<string, unknown>,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { customer: api },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.workspace,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  workerAnswers: () => Promise.resolve(true),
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
const BIA_RESTORED = "Cliente “Bia Souza” restaurado.";
const ANONYMIZED = "Cliente anonimizado. As vendas dele continuam.";
const OFFLINE_TITLE = /Sem conexão\./;
const EDIT_ANA = /Editar Ana Lima/;
const EDIT_BIA = /Editar Bia Souza/;

/** The server's rows: an action changes them and the next read of the list shows it. */
let rows: CustomerReadModel[] = [];

function moved(
  id: string,
  change: Partial<CustomerReadModel>
): { changed: boolean; customer: CustomerReadModel } {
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

const failure = (code: string, status: number) =>
  Object.assign(new Error(code), { code, data: { reason: code }, status });

type User = ReturnType<typeof userEvent.setup>;

function page() {
  return (
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
}

function renderPage() {
  const view = render(page());
  return {
    rerender: () => view.rerender(page()),
    user: userEvent.setup(),
  };
}

async function choose(user: User, name: string, item: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

async function archive(user: User, name = "Ana Lima") {
  await choose(user, name, "Arquivar");
  await screen.findByText(`Cliente “${name}” arquivado.`);
}

const undoButton = () => screen.queryByRole("button", { name: "Desfazer" });

function theUndo(): HTMLElement {
  return screen.getByRole("button", { name: "Desfazer" });
}

function deviceCopy(online: boolean) {
  let local = rows.map(toLocalCustomerRow);
  const stores = {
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
  };
  return {
    dataVersion: 0,
    online,
    runtime: {
      // a new object, as the hook gives when the local rows change: the screen reads them again
      localDataChanged: () => {
        device.workspace = { ...device.workspace };
      },
      refreshCounts: () => Promise.resolve(),
      syncNow: () => Promise.resolve(),
    },
    stores,
  };
}

beforeEach(() => {
  device.workspace = null;
  rows = [ana, bia];
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({ customers: rows.filter((row) => row.status === status) })
  );
  api.archive.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(moved(id, ARCHIVED))
  );
  api.restore.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(moved(id, ACTIVE))
  );
  api.anonymizeForPrivacy.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(moved(id, ARCHIVED))
  );
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  api.create.mockResolvedValue({ customer: ana });
});

afterEach(cleanup);

describe("Clientes: Desfazer no aviso de arquivado", () => {
  it("restaura o mesmo cliente com a versão que o arquivar devolveu, sem botão depois e com o foco no aviso", async () => {
    const { user } = renderPage();
    await archive(user);
    expect(screen.queryByRole("button", { name: EDIT_ANA })).toBeNull();

    await user.click(theUndo());

    const notice = await screen.findByRole("group", { name: ANA_RESTORED });
    expect(api.restore).toHaveBeenCalledTimes(1);
    expect(api.restore).toHaveBeenCalledWith({
      expectedVersion: 4,
      id: ana.id,
      organizationId: ORGANIZATION.id,
    });
    expect(screen.queryByText(ANA_ARCHIVED)).toBeNull();
    expect(undoButton()).toBeNull();
    expect(await screen.findByRole("button", { name: EDIT_ANA })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(notice));
  });

  it("com a cópia do aparelho, o cliente arquivado sai da lista e o restaurado volta", async () => {
    device.workspace = deviceCopy(true);
    const { user } = renderPage();
    await archive(user);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: EDIT_ANA })).toBeNull()
    );

    await user.click(theUndo());

    await screen.findByText(ANA_RESTORED);
    expect(await screen.findByRole("button", { name: EDIT_ANA })).toBeTruthy();
  });

  it("sem conexão fica focável, aria-disabled, descrito pelo aviso Sem conexão. e não envia nada", async () => {
    const copy = deviceCopy(true);
    device.workspace = copy;
    const { rerender, user } = renderPage();
    await archive(user);
    expect(theUndo().getAttribute("aria-disabled")).toBeNull();
    expect(theUndo().getAttribute("aria-describedby")).toBeNull();

    device.workspace = { ...copy, online: false };
    rerender();

    const undo = theUndo();
    expect(undo.getAttribute("aria-disabled")).toBe("true");
    expect(undo.hasAttribute("disabled")).toBe(false);
    const reason = document.getElementById(
      undo.getAttribute("aria-describedby") ?? ""
    );
    expect(reason?.textContent).toMatch(OFFLINE_TITLE);
    undo.focus();
    expect(document.activeElement).toBe(undo);
    await user.click(undo);
    await user.keyboard("{Enter}");
    expect(api.restore).not.toHaveBeenCalled();
    expect(screen.getByText(ANA_ARCHIVED)).toBeTruthy();
  });

  const TRANSIENT = [
    [
      "a resposta não chega",
      new TypeError("Failed to fetch"),
      CHANGE_OUTCOME_UNKNOWN,
    ],
    [
      "o servidor está fora",
      failure("SERVICE_UNAVAILABLE", 503),
      customerErrorMessage(failure("SERVICE_UNAVAILABLE", 503), "restore"),
    ],
  ] as const;

  for (const [when, cause, text] of TRANSIENT) {
    it(`quando ${when}, mostra o erro, o aviso e o botão ficam e a nova tentativa restaura`, async () => {
      api.restore.mockRejectedValueOnce(cause);
      const { user } = renderPage();
      await archive(user);

      await user.click(theUndo());

      expect((await screen.findByRole("alert")).textContent).toContain(text);
      expect(screen.getByText(ANA_ARCHIVED)).toBeTruthy();
      await waitFor(() =>
        expect(theUndo().getAttribute("aria-disabled")).toBeNull()
      );

      await user.click(theUndo());

      expect(await screen.findByText(ANA_RESTORED)).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(undoButton()).toBeNull();
      expect(api.restore).toHaveBeenCalledTimes(2);
    });
  }

  const STALE = [
    ["o cliente mudou em outro lugar", failure("CONFLICT", 409)],
    ["o cliente não existe mais", failure("NOT_FOUND", 404)],
  ] as const;

  for (const [when, cause] of STALE) {
    it(`quando ${when}, diz o porquê e tira o botão`, async () => {
      api.restore.mockRejectedValue(cause);
      const { user } = renderPage();
      await archive(user);

      await user.click(theUndo());

      expect((await screen.findByRole("alert")).textContent).toContain(
        customerErrorMessage(cause, "restore")
      );
      expect(undoButton()).toBeNull();
      expect(screen.queryByText(ANA_ARCHIVED)).toBeNull();
    });
  }

  it("toque repetido durante o envio manda um pedido só", async () => {
    let answer = (): void => undefined;
    api.restore.mockImplementation(
      ({ id }: { id: string }) =>
        new Promise((resolve) => {
          answer = () => resolve(moved(id, ACTIVE));
        })
    );
    const { user } = renderPage();
    await archive(user);

    await user.dblClick(theUndo());
    await user.click(theUndo());

    expect(theUndo().getAttribute("aria-disabled")).toBe("true");
    expect(api.restore).toHaveBeenCalledTimes(1);
    answer();
    expect(await screen.findByText(ANA_RESTORED)).toBeTruthy();
  });

  it("arquivar A e depois B deixa o Desfazer só de B, e tocar restaura B", async () => {
    const { user } = renderPage();
    await archive(user, "Ana Lima");
    await archive(user, "Bia Souza");
    expect(screen.queryByText(ANA_ARCHIVED)).toBeNull();
    expect(screen.getByText(BIA_ARCHIVED)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Desfazer" })).toHaveLength(1);

    await user.click(theUndo());

    expect(await screen.findByText(BIA_RESTORED)).toBeTruthy();
    expect(api.restore).toHaveBeenCalledTimes(1);
    expect(api.restore).toHaveBeenCalledWith({
      expectedVersion: 4,
      id: bia.id,
      organizationId: ORGANIZATION.id,
    });
  });

  it("restaurar pelo menu não oferece Desfazer", async () => {
    rows = [{ ...ana, ...ARCHIVED }];
    const { user } = renderPage();
    await user.click(await screen.findByRole("tab", { name: "Arquivados" }));

    await choose(user, "Ana Lima", "Restaurar");

    expect(await screen.findByText(ANA_RESTORED)).toBeTruthy();
    expect(undoButton()).toBeNull();
  });

  it("anonimizar depois de arquivar tira o botão e não oferece outro", async () => {
    const { user } = renderPage();
    await archive(user, "Ana Lima");
    expect(theUndo()).toBeTruthy();

    await choose(user, "Bia Souza", "Anonimizar…");
    await user.click(
      await screen.findByRole("button", { name: "Anonimizar definitivamente" })
    );

    expect(await screen.findByText(ANONYMIZED)).toBeTruthy();
    expect(undoButton()).toBeNull();
  });

  it("um arquivar que não mudou nada não oferece Desfazer", async () => {
    api.archive.mockResolvedValue({
      changed: false,
      customer: { ...ana, ...ARCHIVED },
    });
    const { user } = renderPage();

    await archive(user);

    expect(undoButton()).toBeNull();
  });

  it("Cadastrar outro e Desfazer nunca aparecem juntos", async () => {
    const { user } = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Novo cliente" })
    );
    const form = await screen.findByRole("dialog", { name: "Novo cliente" });
    await user.type(within(form).getByLabelText("Nome"), "Caio");
    await user.type(within(form).getByLabelText("Telefone"), "11900000002");
    await user.click(
      within(form).getByRole("button", { name: "Cadastrar cliente" })
    );
    await screen.findByRole("button", { name: "Cadastrar outro" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await archive(user);

    expect(theUndo()).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Cadastrar outro" })
    ).toBeNull();
  });

  const LATER = [
    [
      "abrir o cliente novo",
      async (user: User) => {
        await user.click(screen.getByRole("button", { name: "Novo cliente" }));
        await user.click(
          await screen.findByRole("button", { name: "Cancelar" })
        );
      },
    ],
    [
      "abrir uma edição",
      async (user: User) => {
        await user.click(screen.getByRole("button", { name: EDIT_BIA }));
        await user.click(
          await screen.findByRole("button", { name: "Cancelar" })
        );
      },
    ],
    [
      "abrir a importação",
      async (user: User) => {
        await user.click(
          screen.getByRole("button", { name: "Importar planilha" })
        );
      },
    ],
    [
      "trocar de aba",
      async (user: User) => {
        await user.click(screen.getByRole("tab", { name: "Arquivados" }));
      },
    ],
  ] as const;

  for (const [what, act] of LATER) {
    it(`${what} tira o Desfazer antigo`, async () => {
      const { user } = renderPage();
      await archive(user);
      await screen.findByRole("button", { name: EDIT_BIA });
      expect(theUndo()).toBeTruthy();

      await act(user);

      await waitFor(() => expect(undoButton()).toBeNull());
      expect(screen.queryByText(ANA_ARCHIVED)).toBeNull();
    });
  }
});
