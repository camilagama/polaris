// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

/** Null is the screen that reads the server; a test that sets it reads the copy of this device. */
const device = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    rows: [] as unknown[],
    version: null as number | null,
  };
  return {
    changed: () => {
      state.version = (state.version ?? 0) + 1;
      for (const listener of listeners) {
        listener();
      }
    },
    listeners,
    state,
    syncNow: vi.fn(() => Promise.resolve()),
  };
});

vi.mock("../offline/runtime/use-local-workspace", async () => {
  const { useMemo, useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    device.listeners.add(listener);
    return () => device.listeners.delete(listener);
  };
  const stores = {
    outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
    writer: {
      rows: () => Promise.resolve(device.state.rows),
      upsert: () => Promise.resolve(),
    },
  };
  return {
    useLocalWorkspace: () => {
      const version = useSyncExternalStore(
        subscribe,
        () => device.state.version
      );
      return useMemo(
        () =>
          version === null
            ? null
            : {
                dataVersion: version,
                online: true,
                runtime: {
                  localDataChanged: device.changed,
                  refreshCounts: () => Promise.resolve(),
                  syncNow: device.syncNow,
                },
                stores,
              },
        [version]
      );
    },
  };
});
vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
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
const abel: CustomerReadModel = {
  ...ana,
  id: "0199c2d0-0000-7000-8000-000000000072",
  name: "Abel Dias",
  phone: "11900000002",
  version: 1,
};

const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const EDIT_ANA = /Editar Ana Lima/;
const KEPT_TYPED = "O que você digitou foi mantido; confira e salve de novo.";
const ARCHIVED_ABEL = "Cliente “Abel Dias” arquivado.";

/** Ana as the server has her: another device changes her, and a save with an old version is refused. */
let server: CustomerReadModel;
let abelArchived: boolean;
let written: unknown[];

function changedElsewhere(notes: string) {
  server = { ...server, notes, version: server.version + 1 };
}

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

const save = () => screen.getByRole("button", { name: "Salvar alterações" });
const nameField = () => screen.getByLabelText<HTMLInputElement>(NAME_LABEL);
const sentVersions = () =>
  api.update.mock.calls.map((call) => call[0].expectedVersion);

async function openEdit(user: User) {
  await user.click(await screen.findByRole("button", { name: EDIT_ANA }));
  await screen.findByRole("dialog", { name: "Editar cliente" });
}

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function saveAndSeeConflict(user: User, times: number) {
  await user.click(save());
  await waitFor(() => expect(api.update).toHaveBeenCalledTimes(times));
  await waitFor(() => expect(save().hasAttribute("disabled")).toBe(false));
  expect(screen.getByRole("alert").textContent).toContain(KEPT_TYPED);
}

/** Ana was changed on another device, the edit is refused for it, and the person reads that what was typed was kept. */
async function editIntoConflict() {
  const user = renderPage();
  await openEdit(user);
  await user.type(nameField(), " Souza");
  changedElsewhere("primeira mudança");
  await saveAndSeeConflict(user, 1);
  return user;
}

async function archiveAbel(user: User) {
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Abel Dias" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
  await screen.findByText(ARCHIVED_ABEL);
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  server = ana;
  abelArchived = false;
  written = [];
  device.listeners.clear();
  device.state.version = null;
  device.state.rows = [];
  device.syncNow.mockReset();
  device.syncNow.mockResolvedValue(undefined);
  api.list.mockImplementation(() =>
    Promise.resolve({
      customers: abelArchived ? [server] : [server, abel],
    })
  );
  api.archive.mockImplementation(() => {
    abelArchived = true;
    return Promise.resolve({ customer: { ...abel, status: "archived" } });
  });
  api.update.mockImplementation((input) => {
    if (input.expectedVersion !== server.version) {
      return Promise.reject(
        Object.assign(new Error("version_conflict"), {
          code: "CONFLICT",
          data: { reason: "version_conflict" },
          status: 409,
        })
      );
    }
    written.push(input);
    return Promise.resolve({ changed: true, customer: server });
  });
});

afterEach(cleanup);

describe("a versão enviada depois de um conflito", () => {
  it("fechar, arquivar outro e reabrir não passa por cima da mudança que a pessoa não viu", async () => {
    const user = await editIntoConflict();
    await pressEscape(user);
    changedElsewhere("segunda mudança");
    await archiveAbel(user);

    await openEdit(user);
    expect(nameField().value).toBe("Ana Lima Souza");
    await saveAndSeeConflict(user, 2);

    expect(sentVersions()).toEqual([3, 4]);
    expect(written).toEqual([]);

    await user.click(save());
    await waitFor(() => expect(written).toHaveLength(1));
    expect(sentVersions()).toEqual([3, 4, 5]);
  });

  it("salvar de novo sem fechar envia a versão da releitura do conflito", async () => {
    const user = await editIntoConflict();

    await user.click(save());

    await waitFor(() => expect(written).toHaveLength(1));
    expect(sentVersions()).toEqual([3, 4]);
  });

  it("usar o cadastro existente envia a versão dos dados do quadro, não a de um conflito anterior", async () => {
    const user = await editIntoConflict();
    await pressEscape(user);
    changedElsewhere("segunda mudança");
    api.findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: server, matchedBy: ["phone"] }],
    });
    await user.click(screen.getByRole("button", { name: "Novo cliente" }));
    await screen.findByRole("dialog");
    await user.type(nameField(), "Ana");
    await user.type(screen.getByLabelText(PHONE_LABEL), "11900000001");
    await user.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
    await user.click(
      await screen.findByRole("button", { name: "Usar existente: Ana Lima" })
    );

    await user.click(save());

    await waitFor(() => expect(written).toHaveLength(1));
    expect(sentVersions()).toEqual([3, 5]);
  });
});

/** The row of this device's copy, brought up to the server's by a sync. */
function pullIntoDevice() {
  device.state.rows = [server];
}

describe("a versão enviada depois de um conflito, com a lista lida do aparelho", () => {
  beforeEach(() => {
    device.state.version = 0;
    device.state.rows = [ana];
    device.syncNow.mockImplementation(() => {
      pullIntoDevice();
      return Promise.resolve();
    });
  });

  it("uma sincronização por outro motivo não troca a versão do rascunho", async () => {
    const user = await editIntoConflict();
    await pressEscape(user);
    changedElsewhere("segunda mudança");
    await act(async () => {
      pullIntoDevice();
      device.changed();
      await Promise.resolve();
    });

    await openEdit(user);
    await saveAndSeeConflict(user, 2);

    expect(sentVersions()).toEqual([3, 4]);
    expect(written).toEqual([]);
  });

  it("salvar de novo sem fechar envia a versão da releitura do conflito", async () => {
    const user = await editIntoConflict();

    await user.click(save());

    await waitFor(() => expect(written).toHaveLength(1));
    expect(sentVersions()).toEqual([3, 4]);
  });
});
