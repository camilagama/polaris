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
import { customerErrorMessage } from "./customers-model";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  anonymizeForPrivacy: vi.fn(),
  archive: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      anonymizeForPrivacy: api.anonymizeForPrivacy,
      archive: api.archive,
      findPossibleDuplicates: api.findPossibleDuplicates,
      list: api.list,
      restore: api.restore,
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

const CUSTOMER_ID = "0199c2d0-0000-7000-8000-000000000071";

const ana: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: CUSTOMER_ID,
  name: "Ana Lima",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};

const archivedAna: CustomerReadModel = {
  ...ana,
  archivedAt: "2026-11-01T12:00:00.000Z",
  status: "archived",
};

const ENTRY = {
  expectedVersion: 3,
  id: CUSTOMER_ID,
  organizationId: ORGANIZATION.id,
};

const failure = (code: string, reason: string, status: number) =>
  Object.assign(new Error(reason), { code, data: { reason }, status });

const ARCHIVED_NOTICE = "Cliente “Ana Lima” arquivado.";
const RESTORED_NOTICE = "Cliente “Ana Lima” restaurado.";
const ANONYMIZED_NOTICE = "Cliente anonimizado. As vendas dele continuam.";
const REVISE_FIELDS = /Revise os campos/;
const LOAD_FAILED = /Não foi possível carregar os clientes/;
const CONFLICT_TEXT =
  "Os dados do cliente mudaram em outro lugar. A lista foi atualizada.";
const EDIT_CONFLICT_TEXT =
  "Os dados do cliente mudaram em outro lugar. O que você digitou foi mantido; confira e salve de novo.";
const FORBIDDEN_TEXT = "Sua conta não tem acesso a esta loja ou a esta ação.";
const UNDO_WARNING = /Não dá para desfazer/;
const EDIT_ROW = /Editar Ana Lima/;
const UPDATED_NOTICE = /atualizado\./;

function renderPage() {
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
}

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
  );
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ customers: [ana] });
  connection.workerAnswers.mockReset();
  connection.workerAnswers.mockResolvedValue(true);
});

afterEach(cleanup);

const cut = () => new TypeError("Failed to fetch");

describe("a conexão que cai antes da resposta de uma ação", () => {
  const ACTIONS = [
    ["archive", "Arquivar", api.archive],
    ["restore", "Restaurar", api.restore],
    ["anonymize", "Anonimizar…", api.anonymizeForPrivacy],
  ] as const;

  for (const [action, label, call] of ACTIONS) {
    it(`${action}: diz que não sabe se foi salvo e lê a lista de novo quando o Worker ainda responde`, async () => {
      api.list.mockResolvedValue({
        customers: [action === "restore" ? archivedAna : ana],
      });
      call.mockRejectedValue(cut());
      const user = userEvent.setup();
      renderPage();
      if (action === "restore") {
        await user.click(
          await screen.findByRole("tab", { name: "Arquivados" })
        );
      }
      await openMenu(user);
      const readsBefore = api.list.mock.calls.length;
      await user.click(await screen.findByRole("menuitem", { name: label }));
      if (action === "anonymize") {
        await user.click(
          await screen.findByRole("button", {
            name: "Anonimizar definitivamente",
          })
        );
      }

      expect(await screen.findByText(CHANGE_OUTCOME_UNKNOWN)).toBeTruthy();
      expect(screen.queryByText(REVISE_FIELDS)).toBeNull();
      await waitFor(() =>
        expect(api.list).toHaveBeenCalledTimes(readsBefore + 1)
      );
    });
  }

  it("com o Worker fora do ar espera a conexão voltar e só então lê a lista", async () => {
    connection.workerAnswers.mockResolvedValue(false);
    api.archive.mockRejectedValue(cut());
    const user = userEvent.setup();
    renderPage();
    await openMenu(user);
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    expect(await screen.findByText(CHANGE_OUTCOME_UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(connection.workerAnswers).toHaveBeenCalled());
    expect(api.list).toHaveBeenCalledTimes(1);

    connection.onReturn.current();

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    expect(api.archive).toHaveBeenCalledTimes(1);
  });

  it("se a sonda responde mas a leitura da lista também cai, a lista é lida quando a conexão voltar", async () => {
    api.archive.mockRejectedValue(cut());
    const user = userEvent.setup();
    renderPage();
    await openMenu(user);
    api.list.mockRejectedValueOnce(cut());
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText(LOAD_FAILED)).toBeTruthy());

    connection.onReturn.current();

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    expect(await screen.findByText("Ana Lima")).toBeTruthy();
    expect(api.archive).toHaveBeenCalledTimes(1);
  });

  it("editar: a queda antes da resposta mantém o formulário preenchido, diz que não sabe se foi salvo e lê a lista de novo", async () => {
    api.update.mockRejectedValue(cut());
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
    const name = await screen.findByLabelText("Nome");
    await user.clear(name);
    await user.type(name, "Ana Lima Souza");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      CHANGE_OUTCOME_UNKNOWN
    );
    expect(screen.queryByText(REVISE_FIELDS)).toBeNull();
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe(
      "Ana Lima Souza"
    );
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    expect(api.update).toHaveBeenCalledTimes(1);
  });

  it("uma recusa do servidor não lê a lista de novo por conta própria", async () => {
    api.archive.mockRejectedValue(failure("FORBIDDEN", "forbidden", 403));
    const user = userEvent.setup();
    renderPage();
    await openMenu(user);
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      FORBIDDEN_TEXT
    );
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(connection.workerAnswers).not.toHaveBeenCalled();
  });
});

describe("as ações da página de Clientes", () => {
  it("arquivar manda a versão lida, diz que arquivou e lê a lista de novo", async () => {
    api.archive.mockResolvedValue({
      customer: { ...archivedAna, version: 4 },
    });
    const user = userEvent.setup();
    renderPage();
    await openMenu(user);
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));

    expect(await screen.findByText(ARCHIVED_NOTICE)).toBeTruthy();
    expect(api.archive).toHaveBeenCalledTimes(1);
    expect(api.archive).toHaveBeenCalledWith(ENTRY);
    expect(api.restore).not.toHaveBeenCalled();
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("restaurar, na aba Arquivados, manda a mesma entrada e não arquiva", async () => {
    api.list.mockResolvedValue({ customers: [archivedAna] });
    api.restore.mockResolvedValue({ customer: { ...ana, version: 4 } });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
    await openMenu(user);
    const readsBefore = api.list.mock.calls.length;
    await user.click(
      await screen.findByRole("menuitem", { name: "Restaurar" })
    );

    expect(await screen.findByText(RESTORED_NOTICE)).toBeTruthy();
    expect(api.restore).toHaveBeenCalledTimes(1);
    expect(api.restore).toHaveBeenCalledWith(ENTRY);
    expect(api.archive).not.toHaveBeenCalled();
    expect(api.list).toHaveBeenCalledTimes(readsBefore + 1);
  });

  it("anonimizar pede confirmação sem chamar nada, Manter cliente não chama, e confirmar manda a versão lida", async () => {
    api.anonymizeForPrivacy.mockResolvedValue({
      customer: { ...ana, name: "Cliente anonimizado", version: 4 },
    });
    const user = userEvent.setup();
    renderPage();
    await openMenu(user);
    await user.click(
      await screen.findByRole("menuitem", { name: "Anonimizar…" })
    );

    const box = await screen.findByRole("group", {
      name: "Confirmar a anonimização de Ana Lima",
    });
    expect(within(box).getByText(UNDO_WARNING)).toBeTruthy();
    expect(api.anonymizeForPrivacy).not.toHaveBeenCalled();

    await user.click(
      within(box).getByRole("button", { name: "Manter cliente" })
    );
    expect(
      screen.queryByRole("group", {
        name: "Confirmar a anonimização de Ana Lima",
      })
    ).toBeNull();
    expect(api.anonymizeForPrivacy).not.toHaveBeenCalled();
    expect(api.archive).not.toHaveBeenCalled();

    await openMenu(user);
    await user.click(
      await screen.findByRole("menuitem", { name: "Anonimizar…" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Anonimizar definitivamente" })
    );

    expect(await screen.findByText(ANONYMIZED_NOTICE)).toBeTruthy();
    expect(api.anonymizeForPrivacy).toHaveBeenCalledTimes(1);
    expect(api.anonymizeForPrivacy).toHaveBeenCalledWith(ENTRY);
  });

  it("uma falha ao arquivar mostra o texto do erro, não diz arquivado, não lê a lista de novo e libera o menu", async () => {
    const conflict = failure("FORBIDDEN", "forbidden", 403);
    api.archive.mockRejectedValue(conflict);
    const user = userEvent.setup();
    renderPage();
    await openMenu(user);
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      customerErrorMessage(conflict, "archive")
    );
    expect(alert.textContent).toContain(FORBIDDEN_TEXT);
    expect(screen.queryByText(ARCHIVED_NOTICE)).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Arquivando…")).toBeNull();

    const menu = screen.getByRole("button", {
      name: "Mais ações para Ana Lima",
    });
    expect(menu.hasAttribute("disabled")).toBe(false);
    await user.click(menu);
    expect(
      await screen.findByRole("menuitem", { name: "Arquivar" })
    ).toBeTruthy();
  });

  it("editar abre o formulário com os dados, salva com a versão lida sem conferir repetidos e diz o nome da resposta", async () => {
    api.update.mockResolvedValue({
      changed: true,
      customer: { ...ana, name: "Ana Lima Souza", version: 4 },
    });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));

    const name = await screen.findByLabelText("Nome");
    expect((name as HTMLInputElement).value).toBe("Ana Lima");
    expect((screen.getByLabelText("Telefone") as HTMLInputElement).value).toBe(
      "11900000001"
    );
    await user.clear(name);
    await user.type(name, "Ana Lima Souza");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(
      await screen.findByText("Cliente “Ana Lima Souza” atualizado.")
    ).toBeTruthy();
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(api.update).toHaveBeenCalledWith({
      email: "",
      expectedVersion: 3,
      id: CUSTOMER_ID,
      name: "Ana Lima Souza",
      notes: "",
      organizationId: ORGANIZATION.id,
      phone: "11900000001",
    });
    expect(api.findPossibleDuplicates).not.toHaveBeenCalled();
  });

  it("editar com e-mail incompleto marca só o e-mail, leva o foco a ele e não chama o servidor", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
    const email = await screen.findByLabelText("E-mail");
    await user.type(email, "abc@");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(
      await screen.findByText(
        "Digite um e-mail completo, como nome@exemplo.com."
      )
    ).toBeTruthy();
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Telefone").getAttribute("aria-invalid")).toBe(
      null
    );
    await waitFor(() => expect(document.activeElement).toBe(email));
    expect(api.update).not.toHaveBeenCalled();
  });

  it("editar só o nome de um cliente que já tem e-mail completo, com espaços nas pontas, salva sem recusar o e-mail", async () => {
    api.list.mockResolvedValue({
      customers: [{ ...ana, email: "ana@exemplo.com" }],
    });
    api.update.mockResolvedValue({
      changed: true,
      customer: { ...ana, name: "Ana Souza", version: 4 },
    });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
    const email = await screen.findByLabelText("E-mail");
    await user.type(email, " ");
    const name = screen.getByLabelText("Nome");
    await user.clear(name);
    await user.type(name, "Ana Souza");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(await screen.findByText(UPDATED_NOTICE)).toBeTruthy();
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(email.getAttribute("aria-invalid")).toBeNull();
  });

  it("salvar uma edição que não mudou nada diz Nada mudou.", async () => {
    api.update.mockResolvedValue({ changed: false, customer: ana });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
    await user.click(
      await screen.findByRole("button", { name: "Salvar alterações" })
    );

    expect(await screen.findByText("Nada mudou.")).toBeTruthy();
    expect(screen.queryByText(UPDATED_NOTICE)).toBeNull();
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(api.findPossibleDuplicates).not.toHaveBeenCalled();
  });
});

describe("a versão recusada em outra aba (CONFLICT)", () => {
  const conflict = () => failure("CONFLICT", "version_conflict", 409);
  const newer: CustomerReadModel = {
    ...ana,
    name: "Ana Lima Costa",
    version: 5,
  };

  async function openEditAndType(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
    const name = await screen.findByLabelText("Nome");
    await user.clear(name);
    await user.type(name, "Ana Lima Souza");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
  }

  it("editar: lê a lista de novo sem perguntar ao Worker, mostra o dado novo e mantém o texto digitado no formulário", async () => {
    api.update.mockRejectedValue(conflict());
    api.list
      .mockResolvedValueOnce({ customers: [ana] })
      .mockResolvedValue({ customers: [newer] });
    const user = userEvent.setup();
    renderPage();
    await openEditAndType(user);

    expect((await screen.findByRole("alert")).textContent).toContain(
      EDIT_CONFLICT_TEXT
    );
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    expect(connection.workerAnswers).not.toHaveBeenCalled();
    expect(
      screen.getByText("Ana Lima Costa", { ignore: "input, [aria-hidden]" })
    ).toBeTruthy();
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe(
      "Ana Lima Souza"
    );
  });

  it("editar: o segundo Salvar manda a versão da linha relida e conclui", async () => {
    api.update.mockRejectedValueOnce(conflict()).mockResolvedValueOnce({
      changed: true,
      customer: { ...newer, name: "Ana Lima Souza", version: 6 },
    });
    api.list
      .mockResolvedValueOnce({ customers: [ana] })
      .mockResolvedValue({ customers: [newer] });
    const user = userEvent.setup();
    renderPage();
    await openEditAndType(user);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await screen.findByRole("alert");
    const save = screen.getByRole("button", { name: "Salvar alterações" });
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(false));
    await user.click(save);

    expect(
      await screen.findByText("Cliente “Ana Lima Souza” atualizado.")
    ).toBeTruthy();
    expect(api.update).toHaveBeenCalledTimes(2);
    expect(api.update).toHaveBeenLastCalledWith({
      email: "",
      expectedVersion: 5,
      id: CUSTOMER_ID,
      name: "Ana Lima Souza",
      notes: "",
      organizationId: ORGANIZATION.id,
      phone: "11900000001",
    });
  });

  it("editar: uma releitura da lista que não veio de um CONFLICT não troca a versão que o Salvar manda", async () => {
    api.update.mockRejectedValueOnce(cut()).mockResolvedValueOnce({
      changed: true,
      customer: { ...ana, name: "Ana Lima Souza", version: 6 },
    });
    api.list
      .mockResolvedValueOnce({ customers: [ana] })
      .mockResolvedValue({ customers: [newer] });
    const user = userEvent.setup();
    renderPage();
    await openEditAndType(user);
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(
      await screen.findByText("Cliente “Ana Lima Souza” atualizado.")
    ).toBeTruthy();
    expect(api.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 3 })
    );
  });

  const LIFECYCLE = [
    ["arquivar", api.archive, "menuitem", "Arquivar", ana],
    ["restaurar", api.restore, "menuitem", "Restaurar", archivedAna],
    [
      "anonimizar",
      api.anonymizeForPrivacy,
      "button",
      "Anonimizar definitivamente",
      ana,
    ],
  ] as const;

  for (const [label, mock, role, name, row] of LIFECYCLE) {
    it(`${label}: lê a lista de novo e diz que ela foi atualizada`, async () => {
      mock.mockRejectedValue(conflict());
      api.list.mockResolvedValue({ customers: [row] });
      const user = userEvent.setup();
      renderPage();
      if (label === "restaurar") {
        await user.click(
          await screen.findByRole("tab", { name: "Arquivados" })
        );
      }
      await openMenu(user);
      if (label === "anonimizar") {
        await user.click(
          await screen.findByRole("menuitem", { name: "Anonimizar…" })
        );
      }
      const readsBefore = api.list.mock.calls.length;
      await user.click(await screen.findByRole(role, { name }));

      expect((await screen.findByRole("alert")).textContent).toContain(
        CONFLICT_TEXT
      );
      await waitFor(() =>
        expect(api.list).toHaveBeenCalledTimes(readsBefore + 1)
      );
      expect(connection.workerAnswers).not.toHaveBeenCalled();
    });
  }
});
