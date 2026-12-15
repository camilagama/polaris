// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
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
const NAME_FIELD = "Nome da forma de receber";
const NOT_CONFIRMED = /Não deu para confirmar se a forma de receber/;
const NEW_PROFILE = { name: "Nova forma de receber" };
const CREATE = { name: "Criar forma de receber" };
const CREATE_ANYWAY = { name: "Criar mesmo assim" };
const SAVE = { name: "Salvar alterações" };
const DUPLICATE_WARNING =
  "Já existe uma forma de receber chamada “Link de pagamento” na lista.";

function profile(
  overrides: Partial<PaymentProfileReadModel> = {}
): PaymentProfileReadModel {
  return {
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
    ...overrides,
  };
}

const listOf = (...profiles: PaymentProfileReadModel[]) => ({ profiles });
const LINK = profile({
  id: "0199c2d0-0000-7000-8000-000000000003",
  name: "Link de pagamento",
});

/** What `fetch` throws when the answer never came: the save may or may not have reached the server. */
const noAnswer = () => new TypeError("Failed to fetch");

async function typeNewName(name: string) {
  fireEvent.click(await screen.findByRole("button", NEW_PROFILE));
  fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
    target: { value: name },
  });
}

describe("Formas de receber, criar de novo depois de uma resposta cortada", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
  });
  afterEach(cleanup);

  it("criar cortado, a lista mostra a forma e criar de novo pergunta antes; “Criar mesmo assim” cria", async () => {
    server.list.mockResolvedValueOnce(listOf()).mockResolvedValue(listOf(LINK));
    server.create.mockRejectedValueOnce(noAnswer()).mockResolvedValueOnce({});
    render(<PaymentProfilesPage />);
    await typeNewName("Link de pagamento");
    fireEvent.click(screen.getByRole("button", CREATE));
    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await screen.findByText(NOT_CONFIRMED);

    fireEvent.click(screen.getByRole("button", CREATE));

    expect(await screen.findByText(DUPLICATE_WARNING)).toBeTruthy();
    expect(server.create).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", CREATE_ANYWAY));
    await waitFor(() => expect(server.create).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());
    expect(screen.queryByText(DUPLICATE_WARNING)).toBeNull();
  });

  it("criar com um nome que já está na lista, sem resposta cortada, cria direto: o nome não é único", async () => {
    server.list.mockResolvedValue(listOf(LINK));
    server.create.mockResolvedValue({});
    render(<PaymentProfilesPage />);
    await typeNewName("Link de pagamento");

    fireEvent.click(screen.getByRole("button", CREATE));

    await waitFor(() => expect(server.create).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());
    expect(screen.queryByText(DUPLICATE_WARNING)).toBeNull();
  });

  it("editar uma forma para um nome que outra já tem salva direto, sem a pergunta de nome repetido", async () => {
    const user = userEvent.setup();
    server.list.mockResolvedValue(listOf(profile(), LINK));
    server.update.mockResolvedValue({});
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Maquininha" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Editar forma de receber Maquininha",
      })
    );
    fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
      target: { value: "Link de pagamento" },
    });

    fireEvent.click(screen.getByRole("button", SAVE));

    await waitFor(() => expect(server.update).toHaveBeenCalledTimes(1));
    expect(server.update.mock.calls[0]?.[0]).toMatchObject({
      name: "Link de pagamento",
    });
    expect(screen.queryByText(DUPLICATE_WARNING)).toBeNull();
  });
});
