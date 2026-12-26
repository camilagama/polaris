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
  create: vi.fn(),
  list: vi.fn(),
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
      create: server.create,
      list: server.list,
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
const { hasUnsentWork } = await import("../lib/unsent-work");

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const NAME_FIELD = "Nome da forma de receber";
const DAYS_FIELD = "Cai na conta em quantos dias";
const NOT_CONFIRMED = /Não deu para confirmar se a forma de receber/;
const MAYBE_SAVED = "Esta forma de receber pode já ter sido salva.";
const DUPLICATE_WARNING =
  "Já existe uma forma de receber chamada “Boleto” na lista.";
const NEW_PROFILE = { name: "Nova forma de receber" };
const CREATE = { name: "Criar forma de receber" };
const SAVE = { name: "Salvar alterações" };
const CANCEL = { name: "Cancelar" };
const DISCARD = { name: "Descartar" };

function profile(id: string, name: string): PaymentProfileReadModel {
  return {
    archivedAt: null,
    createdAt: AT,
    id,
    name,
    organizationId: "0199c2d0-0000-7000-8000-00000000a001",
    rules: [
      {
        anticipationFee: NO_FEE,
        expectedSettlementDays: 1,
        id: `${id}-rule`,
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
}

const MACHINE = profile("0199c2d0-0000-7000-8000-000000000001", "Maquininha");
const LINK = profile("0199c2d0-0000-7000-8000-000000000003", "Link");
const BOLETO = profile("0199c2d0-0000-7000-8000-000000000005", "Boleto");

const type = (label: string, value: string, index = 0) =>
  fireEvent.change(screen.getAllByLabelText(label)[index] as HTMLInputElement, {
    target: { value },
  });
const fieldValue = (label: string, index = 0) =>
  (screen.getAllByLabelText(label)[index] as HTMLInputElement).value;
const formClosed = () =>
  waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());

async function openNew() {
  fireEvent.click(await screen.findByRole("button", NEW_PROFILE));
  await screen.findByLabelText(NAME_FIELD);
}

async function openEdit(name: string) {
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(
    await screen.findByRole("menuitem", {
      name: `Editar forma de receber ${name}`,
    })
  );
  await screen.findByLabelText(NAME_FIELD);
}

async function dismiss() {
  fireEvent.keyDown(document.activeElement ?? document.body, {
    code: "Escape",
    key: "Escape",
  });
  await formClosed();
}

async function keepNew(name: string) {
  await openNew();
  type(NAME_FIELD, name);
  await dismiss();
}

describe("Formas de receber, o cadastro novo e a edição guardados", {
  timeout: 30_000,
}, () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ profiles: [MACHINE, LINK] });
    server.create.mockResolvedValue({});
    server.update.mockResolvedValue({});
  });
  afterEach(cleanup);

  it("editar outra forma não apaga o cadastro novo, que volta com as regras", async () => {
    render(<PaymentProfilesPage />);
    await openNew();
    type(NAME_FIELD, "Boleto");
    type(DAYS_FIELD, "3");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar regra" }));
    type(DAYS_FIELD, "7", 1);
    await dismiss();
    await openEdit("Maquininha");
    expect(fieldValue(NAME_FIELD)).toBe("Maquininha");
    await dismiss();

    await openNew();

    expect(fieldValue(NAME_FIELD)).toBe("Boleto");
    expect(fieldValue(DAYS_FIELD)).toBe("3");
    expect(fieldValue(DAYS_FIELD, 1)).toBe("7");
  });

  it("abrir Nova não apaga o que foi mudado na edição", async () => {
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    await dismiss();
    await openNew();
    expect(fieldValue(NAME_FIELD)).toBe("");
    await dismiss();

    await openEdit("Maquininha");

    expect(fieldValue(NAME_FIELD)).toBe("Maquininha da loja");
  });

  it("entre edições a vaga é uma só: abrir outra descarta o digitado na anterior", async () => {
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    await dismiss();
    await openEdit("Link");
    expect(fieldValue(NAME_FIELD)).toBe("Link");
    await dismiss();

    await openEdit("Maquininha");

    expect(fieldValue(NAME_FIELD)).toBe("Maquininha");
  });

  it("salvar uma edição deixa o cadastro novo guardado", async () => {
    render(<PaymentProfilesPage />);
    await keepNew("Boleto");
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    fireEvent.click(screen.getByRole("button", SAVE));
    await formClosed();

    await openNew();

    expect(fieldValue(NAME_FIELD)).toBe("Boleto");
  });

  it("Cancelar uma edição sem mudança deixa o cadastro novo guardado", async () => {
    render(<PaymentProfilesPage />);
    await keepNew("Boleto");
    await openEdit("Maquininha");
    fireEvent.click(screen.getByRole("button", CANCEL));
    await formClosed();

    await openNew();

    expect(fieldValue(NAME_FIELD)).toBe("Boleto");
  });

  it("Descartar uma edição apaga só a edição", async () => {
    render(<PaymentProfilesPage />);
    await keepNew("Boleto");
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    fireEvent.click(screen.getByRole("button", CANCEL));
    fireEvent.click(screen.getByRole("button", DISCARD));
    await formClosed();

    await openNew();
    expect(fieldValue(NAME_FIELD)).toBe("Boleto");
    await dismiss();
    await openEdit("Maquininha");
    expect(fieldValue(NAME_FIELD)).toBe("Maquininha");
  });

  it("descartar o cadastro novo apaga só o cadastro novo", async () => {
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    await dismiss();
    await openNew();
    type(NAME_FIELD, "Boleto");
    fireEvent.click(screen.getByRole("button", CANCEL));
    fireEvent.click(screen.getByRole("button", DISCARD));
    await formClosed();

    await openEdit("Maquininha");

    expect(fieldValue(NAME_FIELD)).toBe("Maquininha da loja");
  });

  it("a dúvida do criar cortado sobrevive a editar e salvar outra: criar o mesmo nome pergunta antes", async () => {
    server.list
      .mockResolvedValueOnce({ profiles: [MACHINE] })
      .mockResolvedValue({ profiles: [MACHINE, BOLETO] });
    server.create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<PaymentProfilesPage />);
    await openNew();
    type(NAME_FIELD, "Boleto");
    fireEvent.click(screen.getByRole("button", CREATE));
    await screen.findByText(NOT_CONFIRMED);
    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await dismiss();

    await openEdit("Maquininha");
    expect(screen.queryByText(MAYBE_SAVED)).toBeNull();
    type(NAME_FIELD, "Maquininha da loja");
    fireEvent.click(screen.getByRole("button", SAVE));
    await formClosed();

    await openNew();
    expect(fieldValue(NAME_FIELD)).toBe("Boleto");
    expect(screen.getByText(MAYBE_SAVED)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", CREATE));

    expect(await screen.findByText(DUPLICATE_WARNING)).toBeTruthy();
    expect(server.create).toHaveBeenCalledTimes(1);
  });

  it("editar e cancelar outra forma não apaga a dúvida do cadastro novo", async () => {
    server.list
      .mockResolvedValueOnce({ profiles: [MACHINE] })
      .mockResolvedValue({ profiles: [MACHINE, BOLETO] });
    server.create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<PaymentProfilesPage />);
    await openNew();
    type(NAME_FIELD, "Boleto");
    fireEvent.click(screen.getByRole("button", CREATE));
    await screen.findByText(NOT_CONFIRMED);
    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await dismiss();
    await openEdit("Maquininha");
    fireEvent.click(screen.getByRole("button", CANCEL));
    await formClosed();
    expect(screen.getByText(MAYBE_SAVED)).toBeTruthy();

    await openNew();
    fireEvent.click(screen.getByRole("button", CREATE));

    expect(await screen.findByText(DUPLICATE_WARNING)).toBeTruthy();
    expect(server.create).toHaveBeenCalledTimes(1);
  });

  it("a dúvida de uma edição cortada volta com ela e não aparece no cadastro novo", async () => {
    server.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    fireEvent.click(screen.getByRole("button", SAVE));
    await screen.findByText(NOT_CONFIRMED);
    await dismiss();

    await openNew();
    expect(screen.queryByText(MAYBE_SAVED)).toBeNull();
    await dismiss();
    await openEdit("Maquininha");

    expect(fieldValue(NAME_FIELD)).toBe("Maquininha da loja");
    expect(screen.getByText(MAYBE_SAVED)).toBeTruthy();
  });

  it("o cadastro novo guardado segura a troca de versão com a edição aberta e depois de fechada", async () => {
    render(<PaymentProfilesPage />);
    await keepNew("Boleto");
    await openEdit("Maquininha");
    expect(hasUnsentWork()).toBe(true);
    fireEvent.click(screen.getByRole("button", CANCEL));
    await formClosed();

    expect(hasUnsentWork()).toBe(true);
  });

  it("a edição guardada segura a troca de versão com o cadastro novo aberto e depois de descartado", async () => {
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    await dismiss();
    await openNew();
    expect(hasUnsentWork()).toBe(true);
    fireEvent.click(screen.getByRole("button", CANCEL));
    await formClosed();

    expect(hasUnsentWork()).toBe(true);
  });

  it("fechar sem digitar não segura a troca de versão", async () => {
    render(<PaymentProfilesPage />);
    await openNew();
    await dismiss();
    await openEdit("Maquininha");
    await dismiss();

    expect(hasUnsentWork()).toBe(false);
  });
});
