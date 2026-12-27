// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: {
      archive: server.archive,
      create: server.create,
      list: server.list,
      restore: server.restore,
      update: server.update,
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const NOTHING_CHANGED = "Nada mudou.";
const UPDATED = /atualizada/;
const CUT = { code: "SERVICE_UNAVAILABLE" };
const NAME_FIELD = "Nome da forma de receber";
const SAVE = { name: "Salvar alterações" };

const existing: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  rules: [
    {
      anticipationFee: NO_FEE,
      expectedSettlementDays: 1,
      id: "0199c2d0-0000-7000-8000-000000000002",
      installmentPlan: null,
      installments: null,
      method: "pix",
      processingFee: NO_FEE,
    },
  ],
  status: "active",
  updatedAt: AT,
  version: 1,
};
type User = ReturnType<typeof userEvent.setup>;

async function renderPage() {
  const user = userEvent.setup();
  render(<PaymentProfilesPage />);
  await screen.findByRole("button", { name: "Mais ações para Maquininha" });
  return user;
}

async function openEdit(user: User) {
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Maquininha" })
  );
  await user.click(
    await screen.findByRole("menuitem", {
      name: "Editar forma de receber Maquininha",
    })
  );
  await screen.findByLabelText(NAME_FIELD);
}

const save = (user: User) => user.click(screen.getByRole("button", SAVE));

/** The first save gets no answer, and the form stays open with the doubt. */
async function saveAndLoseTheAnswer(user: User) {
  server.update.mockRejectedValueOnce(CUT);
  await openEdit(user);
  await user.type(screen.getByLabelText(NAME_FIELD), " b");
  await save(user);
  await screen.findByRole("button", { name: "Fechar e conferir" });
}

const dialogGone = () =>
  waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());

describe("aviso de uma forma de receber editada", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ profiles: [existing] });
  });
  afterEach(cleanup);

  it("sem nada a mudar: diz Nada mudou. e relê a lista", async () => {
    server.update.mockResolvedValue({ changed: false, profile: existing });
    const user = await renderPage();
    await openEdit(user);

    await save(user);

    await dialogGone();
    await screen.findByText(NOTHING_CHANGED);
    expect(screen.queryByText(UPDATED)).toBeNull();
    expect(server.list).toHaveBeenCalledTimes(2);
  });

  it("com mudança: diz que atualizou", async () => {
    server.update.mockResolvedValue({ changed: true, profile: existing });
    const user = await renderPage();
    await openEdit(user);

    await save(user);

    await dialogGone();
    await screen.findByText("Forma de receber “Maquininha” atualizada.");
    expect(screen.queryByText(NOTHING_CHANGED)).toBeNull();
  });

  it("reenvio depois de envio sem resposta: mantém a frase de sucesso", async () => {
    server.update.mockResolvedValue({ changed: false, profile: existing });
    const user = await renderPage();
    await saveAndLoseTheAnswer(user);

    await save(user);

    await dialogGone();
    await screen.findByText("Forma de receber “Maquininha b” atualizada.");
    expect(screen.queryByText(NOTHING_CHANGED)).toBeNull();
  });

  it("reenvio do digitado que ficou depois de fechar por Esc: mantém a frase", async () => {
    server.update.mockResolvedValue({ changed: false, profile: existing });
    const user = await renderPage();
    await saveAndLoseTheAnswer(user);
    await user.keyboard("{Escape}");
    await dialogGone();

    await openEdit(user);
    await save(user);

    await dialogGone();
    await screen.findByText("Forma de receber “Maquininha b” atualizada.");
    expect(screen.queryByText(NOTHING_CHANGED)).toBeNull();
  });

  it("depois de Cancelar, abrir de novo é outra edição: diz Nada mudou.", async () => {
    server.update.mockResolvedValue({ changed: false, profile: existing });
    const user = await renderPage();
    await saveAndLoseTheAnswer(user);
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await user.click(await screen.findByRole("button", { name: "Descartar" }));
    await dialogGone();

    await openEdit(user);
    await save(user);

    await dialogGone();
    await screen.findByText(NOTHING_CHANGED);
    expect(screen.queryByText(UPDATED)).toBeNull();
  });
});
