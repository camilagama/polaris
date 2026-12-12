// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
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
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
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

const EDIT_ROW = /Editar Ana Lima/;
const UPDATED_LIST = "A lista foi atualizada.";
const UNREAD_TEXT =
  "Os dados do cliente mudaram em outro lugar. Atualize a lista e tente novamente.";
const conflict = () =>
  Object.assign(new Error("version_conflict"), {
    code: "CONFLICT",
    data: { reason: "version_conflict" },
    status: 409,
  });

function renderPage() {
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  connection.workerAnswers.mockReset();
  connection.workerAnswers.mockResolvedValue(true);
});

afterEach(cleanup);

async function expectUnreadText(readsBefore: number) {
  await waitFor(() =>
    expect(api.list.mock.calls.length).toBeGreaterThan(readsBefore)
  );
  await waitFor(() => expect(document.body.textContent).toContain(UNREAD_TEXT));
  expect(document.body.textContent).not.toContain(UPDATED_LIST);
}

describe("o CONFLICT cuja releitura da lista falhou", () => {
  it("editar: não diz que a lista foi atualizada e pede para atualizar", async () => {
    api.update.mockRejectedValue(conflict());
    api.list
      .mockResolvedValueOnce({ customers: [ana] })
      .mockRejectedValue(new Error("leitura falhou"));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
    const name = await screen.findByLabelText("Nome");
    await user.clear(name);
    await user.type(name, "Ana Lima Souza");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await expectUnreadText(1);
  });

  const LIFECYCLE = [
    ["arquivar", api.archive, "menuitem", "Arquivar"],
    [
      "anonimizar",
      api.anonymizeForPrivacy,
      "button",
      "Anonimizar definitivamente",
    ],
  ] as const;

  for (const [label, mock, role, name] of LIFECYCLE) {
    it(`${label}: não diz que a lista foi atualizada e pede para atualizar`, async () => {
      mock.mockRejectedValue(conflict());
      api.list
        .mockResolvedValueOnce({ customers: [ana] })
        .mockRejectedValue(new Error("leitura falhou"));
      const user = userEvent.setup();
      renderPage();
      await user.click(
        await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
      );
      if (label === "anonimizar") {
        await user.click(
          await screen.findByRole("menuitem", { name: "Anonimizar…" })
        );
      }
      await user.click(await screen.findByRole(role, { name }));

      await expectUnreadText(1);
    });
  }

  it("restaurar: não diz que a lista foi atualizada e pede para atualizar", async () => {
    const archived = {
      ...ana,
      archivedAt: "2026-11-01T12:00:00.000Z",
      status: "archived" as const,
    };
    api.restore.mockRejectedValue(conflict());
    api.list.mockImplementation(() =>
      api.restore.mock.calls.length > 0
        ? Promise.reject(new Error("leitura falhou"))
        : Promise.resolve({ customers: [archived] })
    );
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Restaurar" })
    );

    await expectUnreadText(1);
  });
});
