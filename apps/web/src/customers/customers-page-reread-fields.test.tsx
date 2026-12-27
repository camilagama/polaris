// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { hasUnsentWork } from "../lib/unsent-work";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

/** Null is the screen that reads the server; a test that sets it reads the copy of this device. */
const device = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    online: true,
    rows: [] as unknown[],
    rowsFail: false,
    version: null as number | null,
  };
  return {
    changed: () => {
      state.version = (state.version ?? 0) + 1;
      for (const listener of listeners) {
        listener();
      }
    },
    enqueue: vi.fn(),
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
    outbox: {
      enqueue: device.enqueue,
      snapshot: () => Promise.resolve({ commands: [] }),
    },
    writer: {
      rows: () =>
        device.state.rowsFail
          ? Promise.reject(new Error("leitura da cópia falhou"))
          : Promise.resolve(device.state.rows),
      upsert: () => Promise.resolve(),
    },
  };
  return {
    useLocalWorkspace: (organizationId: string) => {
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
                online: device.state.online,
                runtime: {
                  context: () => ({
                    ...stores,
                    deviceId: "device-1",
                    lease: "lease-1",
                    organizationId,
                  }),
                  localDataChanged: device.changed,
                  refreshCounts: () => Promise.resolve(),
                  syncNow: device.syncNow,
                },
                stores,
              },
        [organizationId, version]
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
  email: "ana@exemplo.com.br",
  id: "0199c2d0-0000-7000-8000-000000000071",
  name: "Ana Lima",
  notes: "Paga no Pix",
  organizationId: ORGANIZATION.id,
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};

const FIELDS = ["name", "phone", "email", "notes"] as const;
type Field = (typeof FIELDS)[number];

const LABELS: Record<Field, RegExp> = {
  email: /^E-mail/,
  name: /^Nome/,
  notes: /^Observações/,
  phone: /^Telefone/,
};
const ELSEWHERE: Record<Field, string> = {
  email: "outra@exemplo.com.br",
  name: "Ana Prado",
  notes: "Paga no cartão",
  phone: "11911112222",
};
const TYPED: Record<Field, string> = {
  email: "digitado@exemplo.com.br",
  name: "Ana Souza",
  notes: "Retira na loja",
  phone: "11933334444",
};

const EDIT_ROW = /Editar Ana/;
const KEPT_TEXT =
  "Os dados do cliente mudaram em outro lugar. O que você digitou foi mantido; confira e salve de novo.";
const UNREAD_TEXT =
  "Os dados do cliente mudaram em outro lugar. Atualize a lista e tente novamente.";
const LIST_TEXT =
  "Os dados do cliente mudaram em outro lugar. A lista foi atualizada.";

/** Ana as the server has her: another device changes her, and a command with an old version is refused. */
let server: CustomerReadModel;

function changedElsewhere(changes: Partial<CustomerReadModel>) {
  server = { ...server, ...changes, version: server.version + 1 };
}

const conflict = () =>
  Object.assign(new Error("version_conflict"), {
    code: "CONFLICT",
    data: { reason: "version_conflict" },
    status: 409,
  });

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const input = (field: Field) =>
  screen.getByLabelText<HTMLInputElement>(LABELS[field]);
const values = () =>
  Object.fromEntries(FIELDS.map((field) => [field, input(field).value]));
const save = () => screen.getByRole("button", { name: "Salvar alterações" });
const sent = (call: number) => api.update.mock.calls[call]?.[0];

async function openEdit(user: User) {
  await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
  await screen.findByRole("dialog", { name: "Editar cliente" });
}

async function type(user: User, field: Field, text: string) {
  await user.clear(input(field));
  await user.type(input(field), text);
}

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function saveAndSeeRefusal(user: User, text: string) {
  const calls = api.update.mock.calls.length;
  await user.click(save());
  await waitFor(() => expect(api.update).toHaveBeenCalledTimes(calls + 1));
  await waitFor(() => expect(save().hasAttribute("disabled")).toBe(false));
  expect(alertsText()).toContain(text);
}

/** A reread that failed also shows the list's own notice, behind the form. */
const alertsText = () =>
  screen
    .getAllByRole("alert")
    .map((alert) => alert.textContent)
    .join(" ");

async function saveAndClose(user: User) {
  await user.click(save());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  server = ana;
  device.enqueue.mockReset();
  device.enqueue.mockResolvedValue({});
  device.listeners.clear();
  device.state.online = true;
  device.state.rows = [];
  device.state.rowsFail = false;
  device.state.version = null;
  device.syncNow.mockReset();
  device.syncNow.mockResolvedValue(undefined);
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({ customers: status === server.status ? [server] : [] })
  );
  api.archive.mockImplementation(() => Promise.reject(conflict()));
  api.update.mockImplementation((command) => {
    if (command.expectedVersion !== server.version) {
      return Promise.reject(conflict());
    }
    return Promise.resolve({ changed: true, customer: server });
  });
});

afterEach(cleanup);

describe("o campo não mexido depois de reler o cliente", () => {
  it("mostra o telefone trocado em outro aparelho, e o segundo salvar leva o nome digitado e ele", async () => {
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    changedElsewhere({ phone: ELSEWHERE.phone });

    await saveAndSeeRefusal(user, KEPT_TEXT);

    expect(input("name").value).toBe(TYPED.name);
    expect(input("phone").value).toBe(ELSEWHERE.phone);
    await saveAndClose(user);
    expect(sent(1)).toMatchObject({
      expectedVersion: 4,
      name: TYPED.name,
      phone: ELSEWHERE.phone,
    });
  });

  it("continua assim depois de Esc e reabrir", async () => {
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    changedElsewhere({ phone: ELSEWHERE.phone });
    await saveAndSeeRefusal(user, KEPT_TEXT);

    await pressEscape(user);
    await openEdit(user);

    expect(input("name").value).toBe(TYPED.name);
    expect(input("phone").value).toBe(ELSEWHERE.phone);
    await saveAndClose(user);
    expect(sent(1)).toMatchObject({
      expectedVersion: 4,
      name: TYPED.name,
      phone: ELSEWHERE.phone,
    });
  });

  it("vale para o rascunho guardado por Esc antes de a pessoa saber da mudança", async () => {
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    await pressEscape(user);
    changedElsewhere({ phone: ELSEWHERE.phone });
    await openEdit(user);

    await saveAndSeeRefusal(user, KEPT_TEXT);

    expect(input("name").value).toBe(TYPED.name);
    expect(input("phone").value).toBe(ELSEWHERE.phone);
    await saveAndClose(user);
    expect(sent(1)).toMatchObject({
      name: TYPED.name,
      phone: ELSEWHERE.phone,
    });
  });

  it.each(FIELDS)(
    "com o outro aparelho trocando os quatro campos, só o digitado fica: %s",
    async (touched) => {
      const user = renderPage();
      await openEdit(user);
      await type(user, touched, TYPED[touched]);
      changedElsewhere(ELSEWHERE);

      await saveAndSeeRefusal(user, KEPT_TEXT);

      const expected = { ...ELSEWHERE, [touched]: TYPED[touched] };
      expect(values()).toEqual(expected);
      await saveAndClose(user);
      expect(sent(1)).toMatchObject(expected);
    }
  );

  it("só um espaço nas pontas não conta como mexido", async () => {
    const user = renderPage();
    await openEdit(user);
    await user.type(input("phone"), " ");
    await type(user, "name", TYPED.name);
    changedElsewhere({ phone: ELSEWHERE.phone });

    await saveAndSeeRefusal(user, KEPT_TEXT);

    expect(input("phone").value).toBe(ELSEWHERE.phone);
  });

  it("o que se digita enquanto o salvar roda fica", async () => {
    let refuse: () => void = () => undefined;
    api.update.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          refuse = () => reject(conflict());
        })
    );
    const user = renderPage();
    await openEdit(user);
    changedElsewhere({ notes: ELSEWHERE.notes, phone: ELSEWHERE.phone });
    await user.click(save());
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    await type(user, "notes", TYPED.notes);

    await act(async () => refuse());

    await waitFor(() => expect(input("phone").value).toBe(ELSEWHERE.phone));
    expect(input("notes").value).toBe(TYPED.notes);
  });

  it("o segundo conflito compara com o que a releitura trouxe, não com a abertura", async () => {
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    changedElsewhere({ phone: ELSEWHERE.phone });
    await saveAndSeeRefusal(user, KEPT_TEXT);
    changedElsewhere({ phone: "11955556666" });

    await saveAndSeeRefusal(user, KEPT_TEXT);

    expect(input("phone").value).toBe("11955556666");
    expect(input("name").value).toBe(TYPED.name);
  });

  it("depois de trocar de aba volta à versão da abertura, sem voltar aos valores antigos", async () => {
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    changedElsewhere({ phone: ELSEWHERE.phone });
    await saveAndSeeRefusal(user, KEPT_TEXT);
    await pressEscape(user);
    await user.click(screen.getByRole("tab", { name: "Arquivados" }));
    await user.click(screen.getByRole("tab", { name: "Ativos" }));
    await openEdit(user);
    expect(input("phone").value).toBe(ELSEWHERE.phone);

    await saveAndSeeRefusal(user, KEPT_TEXT);

    expect(sent(1)).toMatchObject({ expectedVersion: 3 });
    await saveAndClose(user);
    expect(sent(2)).toMatchObject({
      expectedVersion: 4,
      name: TYPED.name,
      phone: ELSEWHERE.phone,
    });
  });

  it("sem nada digitado o formulário não se diz alterado, e reabrir mostra o cliente de agora", async () => {
    const user = renderPage();
    await openEdit(user);
    changedElsewhere(ELSEWHERE);

    await saveAndSeeRefusal(user, KEPT_TEXT);

    expect(values()).toEqual(ELSEWHERE);
    expect(hasUnsentWork()).toBe(false);
    await pressEscape(user);
    expect(hasUnsentWork()).toBe(false);
    changedElsewhere({ name: "Ana Reis" });
    await user.click(screen.getByRole("tab", { name: "Arquivados" }));
    await user.click(screen.getByRole("tab", { name: "Ativos" }));
    await openEdit(user);
    expect(input("name").value).toBe("Ana Reis");
  });

  it("quando a releitura falha, nem campo nem versão mudam", async () => {
    api.list
      .mockResolvedValueOnce({ customers: [ana] })
      .mockRejectedValue(new Error("leitura falhou"));
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    changedElsewhere({ phone: ELSEWHERE.phone });

    await saveAndSeeRefusal(user, UNREAD_TEXT);

    expect(input("phone").value).toBe(ana.phone);
    expect(alertsText()).not.toContain(KEPT_TEXT);
    await saveAndSeeRefusal(user, UNREAD_TEXT);
    expect(sent(1)).toMatchObject({ expectedVersion: 3, phone: ana.phone });
  });

  it("o cliente arquivado em outro aparelho não vem na releitura: nada muda e a tela não manda salvar de novo", async () => {
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    changedElsewhere({
      archivedAt: "2026-10-15T12:00:00.000Z",
      phone: ELSEWHERE.phone,
      status: "archived",
    });

    await saveAndSeeRefusal(user, UNREAD_TEXT);

    expect(input("phone").value).toBe(ana.phone);
    expect(input("name").value).toBe(TYPED.name);
  });

  it("arquivar recusado por conflito continua dizendo que a lista foi atualizada", async () => {
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
    );

    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));

    expect((await screen.findByRole("alert")).textContent).toContain(LIST_TEXT);
  });
});

describe("o campo não mexido, com a lista lida do aparelho", () => {
  beforeEach(() => {
    device.state.version = 0;
    device.state.rows = [ana];
    device.syncNow.mockImplementation(() => {
      device.state.rows = [server];
      return Promise.resolve();
    });
  });

  it("mostra o valor da linha relida da cópia", async () => {
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    changedElsewhere({ phone: ELSEWHERE.phone });

    await saveAndSeeRefusal(user, KEPT_TEXT);

    expect(input("phone").value).toBe(ELSEWHERE.phone);
    await saveAndClose(user);
    expect(sent(1)).toMatchObject({
      expectedVersion: 4,
      name: TYPED.name,
      phone: ELSEWHERE.phone,
    });
  });

  it.each([
    ["a cópia não recebeu a mudança", () => Promise.resolve()],
    [
      "a leitura da cópia falha",
      () => {
        device.state.rowsFail = true;
        return Promise.resolve();
      },
    ],
  ])("quando %s, nada muda e a tela não diz que releu", async (_, sync) => {
    device.syncNow.mockImplementation(sync);
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    changedElsewhere({ phone: ELSEWHERE.phone });

    await saveAndSeeRefusal(user, UNREAD_TEXT);

    expect(input("phone").value).toBe(ana.phone);
    await saveAndSeeRefusal(user, UNREAD_TEXT);
    expect(sent(1)).toMatchObject({ expectedVersion: 3, phone: ana.phone });
  });

  it("sem conexão depois do conflito, a edição guardada leva a versão relida", async () => {
    const user = renderPage();
    await openEdit(user);
    await type(user, "name", TYPED.name);
    changedElsewhere({ phone: ELSEWHERE.phone });
    await saveAndSeeRefusal(user, KEPT_TEXT);
    device.state.online = false;
    act(() => device.changed());

    await saveAndClose(user);

    expect(device.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        baseVersion: 4,
        payload: expect.objectContaining({
          name: TYPED.name,
          phone: ELSEWHERE.phone,
        }),
      })
    );
  });
});
