// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  LocalCustomerReadModel,
} from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import type { OutboxCommand } from "../offline/outbox/command";
import { customerErrorMessage } from "./customers-model";
import { CustomersPage } from "./customers-page";

const ORGANIZATION = vi.hoisted(() => ({
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
}));

const api = vi.hoisted(() => ({ archive: vi.fn(), update: vi.fn() }));

/** The copy of this device: what the runtime holds, changed by the test and by the screen. */
const device = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    /** The organization the runtime answers for when the screen acts. */
    actingFor: "",
    commands: [] as unknown[],
    rows: [] as unknown[],
    snapshot: { dataVersion: 0, online: true },
  };
  const set = (next: Partial<typeof state.snapshot>) => {
    state.snapshot = { ...state.snapshot, ...next };
    for (const listener of listeners) {
      listener();
    }
  };
  const stores = {
    deviceId: "device-1",
    lease: "lease-1",
    outbox: {
      enqueue: (command: object) => {
        const queued = {
          ...command,
          createdAt: "2026-10-14T12:00:00.000Z",
          rejection: null,
          status: "pending",
        };
        state.commands = [...state.commands, queued];
        return Promise.resolve(queued);
      },
      snapshot: () => Promise.resolve({ commands: state.commands }),
    },
    writer: {
      rows: () => Promise.resolve(state.rows),
      upsert: (_collection: string, rows: { id: string }[]) => {
        const ids = new Set(rows.map((row) => row.id));
        state.rows = [
          ...state.rows.filter((row) => !ids.has((row as { id: string }).id)),
          ...rows,
        ];
        return Promise.resolve();
      },
    },
  };
  return {
    listeners,
    set,
    state,
    stores,
    syncNow: vi.fn(() => Promise.resolve()),
  };
});

vi.mock("../offline/runtime/use-local-workspace", async () => {
  const { useMemo, useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    device.listeners.add(listener);
    return () => device.listeners.delete(listener);
  };
  return {
    useLocalWorkspace: () => {
      const snapshot = useSyncExternalStore(
        subscribe,
        () => device.state.snapshot
      );
      return useMemo(
        () => ({
          dataVersion: snapshot.dataVersion,
          online: snapshot.online,
          runtime: {
            context: () => ({
              ...device.stores,
              organizationId: device.state.actingFor,
            }),
            localDataChanged: () =>
              device.set({
                dataVersion: device.state.snapshot.dataVersion + 1,
              }),
            refreshCounts: () => Promise.resolve(),
            syncNow: device.syncNow,
          },
          stores: { ...device.stores, organizationId: ORGANIZATION.id },
        }),
        [snapshot]
      );
    },
  };
});
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => device.state.snapshot.online,
  useConnectionReturn: () => true,
}));
vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));

const ana: LocalCustomerReadModel = {
  archivedAt: null,
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000071",
  name: "Ana Lima",
  notes: null,
  phone: "11900000001",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};
const answered: CustomerReadModel = {
  ...ana,
  anonymizedAt: null,
  createdAt: ana.updatedAt,
  organizationId: ORGANIZATION.id,
  status: "active",
};

function waiting(type: string, payload: Partial<LocalCustomerReadModel>) {
  return {
    commandId: "command-1",
    payload: {
      customerId: ana.id,
      email: null,
      name: ana.name,
      notes: null,
      phone: ana.phone,
      ...payload,
    },
    rejection: null,
    status: "pending",
    type,
  };
}

const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const EDIT_ANA = /Editar Ana Lima/;
const SAVED_ON_DEVICE = "Salvo neste aparelho. Envia quando a conexão voltar.";
const SAVE_FAILED = customerErrorMessage(
  new Error("offline_runtime_unavailable"),
  "save"
);
const LOCKED = "Disponível depois que o cadastro for enviado.";
const OFFLINE_STRIP = /arquivar, restaurar e anonimizar precisam de conexão/;

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

async function createBia(
  user: ReturnType<typeof userEvent.setup>,
  phone = "11900000009"
) {
  await user.click(await screen.findByRole("button", { name: "Novo cliente" }));
  await screen.findByRole("dialog");
  await user.type(screen.getByLabelText(NAME_LABEL), "Bia");
  await user.type(screen.getByLabelText(PHONE_LABEL), phone);
  await user.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
}

const queued = () => device.state.commands as OutboxCommand[];

beforeEach(() => {
  device.listeners.clear();
  device.state.snapshot = { dataVersion: 0, online: true };
  device.state.rows = [ana];
  device.state.commands = [];
  device.state.actingFor = ORGANIZATION.id;
  device.syncNow.mockClear();
  api.archive.mockReset();
  api.update.mockReset();
  api.update.mockResolvedValue({ changed: true, customer: answered });
});

afterEach(cleanup);

describe("Clientes lidos da cópia do aparelho", () => {
  it("marca o cadastro que ainda espera envio", async () => {
    device.state.commands = [waiting("customer.create", {})];
    renderPage();

    expect(await screen.findByText("Aguardando envio")).toBeTruthy();
    expect(screen.getByText(LOCKED)).toBeTruthy();
  });

  it("mostra a alteração que ainda espera envio, por cima da linha", async () => {
    device.state.commands = [waiting("customer.update", { name: "Ana Souza" })];
    renderPage();

    expect(await screen.findByText("Alteração aguardando envio")).toBeTruthy();
    expect(screen.getByText("Ana Souza")).toBeTruthy();
  });

  it("Usar existente não abre a edição de um cadastro que ainda não foi enviado", async () => {
    device.state.commands = [waiting("customer.create", {})];
    const user = renderPage();
    await screen.findByText("Aguardando envio");
    await createBia(user, "11900000001");

    await user.click(
      await screen.findByRole("button", {
        name: "Usar existente: Ana Lima",
      })
    );

    const dialog = screen.getByRole("dialog", { name: "Novo cliente" });
    expect(dialog.textContent).toContain(LOCKED);
  });

  it("sem conexão, cadastra no aparelho, mostra na lista e não tenta enviar", async () => {
    device.state.snapshot = { dataVersion: 0, online: false };
    const user = renderPage();

    await createBia(user);

    expect(await screen.findByText(SAVED_ON_DEVICE)).toBeTruthy();
    expect(await screen.findByText("Bia")).toBeTruthy();
    expect(device.syncNow).not.toHaveBeenCalled();
  });

  it("com conexão, cadastra, envia na hora e diz que cadastrou", async () => {
    const user = renderPage();

    await createBia(user);

    expect(await screen.findByText("Cliente “Bia” cadastrado.")).toBeTruthy();
    expect(device.syncNow).toHaveBeenCalledTimes(1);
  });

  it("não guarda o cadastro na fila de outra loja", async () => {
    device.state.actingFor = "0199c2d0-0000-7000-8000-00000000b002";
    const user = renderPage();

    await createBia(user);

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Cadastrar cliente" })
      ).toHaveProperty("disabled", false)
    );
    expect(screen.getByRole("dialog").textContent).toContain(SAVE_FAILED);
    expect(queued()).toEqual([]);
  });

  it("com conexão, a edição vai ao servidor e não para a fila", async () => {
    const user = renderPage();
    await user.click(await screen.findByRole("button", { name: EDIT_ANA }));

    await user.click(
      await screen.findByRole("button", { name: "Salvar alterações" })
    );

    expect(
      await screen.findByText("Cliente “Ana Lima” atualizado.")
    ).toBeTruthy();
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(queued()).toEqual([]);
  });

  it("sem conexão, diz o que espera e desliga Arquivar e Anonimizar", async () => {
    device.state.snapshot = { dataVersion: 0, online: false };
    const user = renderPage();

    expect(await screen.findByText(OFFLINE_STRIP)).toBeTruthy();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
    );

    await screen.findByRole("menu");
    for (const item of [
      screen.getByRole("menuitem", { name: "Arquivar" }),
      screen.getByRole("menuitem", { name: "Anonimizar…" }),
    ]) {
      expect(item.getAttribute("aria-disabled")).toBe("true");
    }
  });

  it("sem conexão, Restaurar fica desligado nos arquivados", async () => {
    device.state.snapshot = { dataVersion: 0, online: false };
    device.state.rows = [{ ...ana, archivedAt: ana.updatedAt }];
    const user = renderPage();
    await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
    );

    const item = await screen.findByRole("menuitem", { name: "Restaurar" });

    expect(item.getAttribute("aria-disabled")).toBe("true");
  });

  it("Importar planilha volta a ligar quando a conexão volta", async () => {
    device.state.snapshot = { dataVersion: 0, online: false };
    renderPage();
    const button = await screen.findByRole("button", {
      name: "Importar planilha",
    });
    expect(button.getAttribute("aria-disabled")).toBe("true");

    await act(async () => device.set({ online: true }));

    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });
});
