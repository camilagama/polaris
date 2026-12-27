// @vitest-environment happy-dom
import type {
  PaymentProfileReadModel,
  PaymentProfileRuleInput,
} from "@polaris/contracts";
import {
  act,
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
const connection = vi.hoisted(() => ({ returned: () => undefined as unknown }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (returned: () => void) => {
    connection.returned = returned;
    return true;
  },
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({ orpcClient: { paymentProfile: server } }));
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
const CHANGED_TEXT =
  "Esta forma de receber foi alterada em outro lugar. O que você digitou foi mantido; confira e salve de novo.";
const NAME_FIELD = "Nome da forma de receber";
const PERCENTAGE_FIELD = "Porcentagem sobre a venda";
const SAVE = { name: "Salvar alterações" };
const MACHINE_ID = "0199c2d0-0000-7000-8000-000000000001";

function profile(
  id: string,
  name: string,
  percentage: string
): PaymentProfileReadModel {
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
        method: "debit_card",
        processingFee: {
          fixedAmount: null,
          mode: "percentage",
          percentage,
        },
      },
    ],
    status: "active",
    updatedAt: AT,
    version: 1,
  };
}

/** The server as far as the version goes: a write on an old one changes nothing, and a percentage comes back with six decimals. */
let rows: PaymentProfileReadModel[] = [];

interface Update {
  expectedVersion: number;
  id: string;
  name: string;
  rules: PaymentProfileRuleInput[];
}

function write(input: Update) {
  const row = rows.find((candidate) => candidate.id === input.id);
  if (row?.version !== input.expectedVersion) {
    return null;
  }
  const saved: PaymentProfileReadModel = {
    ...row,
    name: input.name,
    rules: input.rules.map((rule, index) => ({
      ...rule,
      anticipationFee: NO_FEE,
      expectedSettlementDays: rule.expectedSettlementDays ?? null,
      id: `${row.id}-rule-${index}`,
      installmentPlan: rule.installmentPlan ?? null,
      installments: rule.installments ?? null,
      processingFee: {
        ...rule.processingFee,
        fixedAmount: rule.processingFee.fixedAmount ?? null,
        percentage: Number(rule.processingFee.percentage).toFixed(6),
      },
    })),
    version: row.version + 1,
  };
  rows = rows.map((candidate) => (candidate.id === row.id ? saved : candidate));
  return { changed: true, profile: saved };
}

function changeElsewhere(percentage: string) {
  rows = rows.map((row) =>
    row.id === MACHINE_ID
      ? {
          ...profile(row.id, row.name, percentage),
          version: row.version + 1,
        }
      : row
  );
}

const savedButCut = () => (input: Update) => {
  write(input);
  return Promise.reject(new TypeError("Failed to fetch"));
};
const cutBeforeSaving = () => () =>
  Promise.reject(new TypeError("Failed to fetch"));

const field = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const sentVersions = () =>
  server.update.mock.calls.map(([input]) => input.expectedVersion);
const formClosed = () =>
  waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());
const listReads = (count: number) =>
  waitFor(() => expect(server.list).toHaveBeenCalledTimes(count));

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

/** Sends, and waits for the save to be over (the button is off while it runs). */
async function save(times: number) {
  fireEvent.click(screen.getByRole("button", SAVE));
  await waitFor(() => expect(server.update).toHaveBeenCalledTimes(times));
  await waitFor(() =>
    expect(
      (screen.queryByRole("button", SAVE) as HTMLButtonElement | null)
        ?.disabled ?? false
    ).toBe(false)
  );
}

async function dismiss() {
  fireEvent.keyDown(document.activeElement ?? document.body, {
    code: "Escape",
    key: "Escape",
  });
  await formClosed();
}

async function createOther() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Nova forma de receber" })
  );
  type(NAME_FIELD, "Boleto");
  fireEvent.click(
    screen.getByRole("button", { name: "Criar forma de receber" })
  );
  await formClosed();
}

async function readAgain() {
  const reads = server.list.mock.calls.length;
  act(() => {
    connection.returned();
  });
  await listReads(reads + 1);
}

describe("Formas de receber: a versão que a edição salva", {
  timeout: 30_000,
}, () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    rows = [profile(MACHINE_ID, "Maquininha", "3.000000")];
    server.list.mockImplementation(() => Promise.resolve({ profiles: rows }));
    server.create.mockResolvedValue({});
    server.update.mockImplementation((input: Update) => {
      const answer = write(input);
      return answer
        ? Promise.resolve(answer)
        : Promise.reject({ code: "CONFLICT" });
    });
  });
  afterEach(cleanup);

  it("com o formulário aberto e a lista relida com a taxa mudada em outro aparelho, salvar leva a versão da abertura e avisa", async () => {
    server.update.mockImplementationOnce(cutBeforeSaving());
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    await save(1);
    await listReads(2);
    changeElsewhere("4.000000");
    await readAgain();

    await save(2);

    expect(sentVersions()).toEqual([1, 1]);
    expect(await screen.findByText(CHANGED_TEXT)).toBeTruthy();
    expect(field(NAME_FIELD).value).toBe("Maquininha da loja");
    expect(field(PERCENTAGE_FIELD).value).toBe("4");
    expect(rows[0]?.rules[0]?.processingFee.percentage).toBe("4.000000");
  });

  it("a edição guardada por Esc e reaberta leva a versão da abertura e avisa", async () => {
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    await dismiss();
    changeElsewhere("4.000000");
    await createOther();
    await listReads(2);
    await openEdit("Maquininha");

    await save(1);

    expect(sentVersions()).toEqual([1]);
    expect(await screen.findByText(CHANGED_TEXT)).toBeTruthy();
    expect(field(NAME_FIELD).value).toBe("Maquininha da loja");
    expect(rows[0]?.rules[0]?.processingFee.percentage).toBe("4.000000");
  });

  it("depois do aviso, também guardada e reaberta, salvar de novo leva a versão relida e conclui", async () => {
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    changeElsewhere("4.000000");
    await save(1);
    await screen.findByText(CHANGED_TEXT);
    await dismiss();
    await openEdit("Maquininha");

    await save(2);

    await formClosed();
    expect(sentVersions()).toEqual([1, 2]);
    expect(rows[0]?.name).toBe("Maquininha da loja");
  });

  it("uma mudança que chega depois do aviso é avisada de novo", async () => {
    server.update
      .mockImplementationOnce(() => Promise.reject({ code: "CONFLICT" }))
      .mockImplementationOnce(cutBeforeSaving());
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    changeElsewhere("4.000000");
    await save(1);
    await screen.findByText(CHANGED_TEXT);
    await save(2);
    changeElsewhere("5.000000");

    await save(3);

    expect(sentVersions()).toEqual([1, 2, 2]);
    expect(await screen.findByText(CHANGED_TEXT)).toBeTruthy();
  });

  it("Cancelar depois do aviso: a edição aberta de novo leva a versão da linha de agora", async () => {
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");
    changeElsewhere("4.000000");
    await save(1);
    await screen.findByText(CHANGED_TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Descartar" }));
    await formClosed();
    changeElsewhere("5.000000");
    await createOther();
    await listReads(3);
    await openEdit("Maquininha");
    type(NAME_FIELD, "Maquininha da loja");

    await save(2);

    await formClosed();
    expect(sentVersions()).toEqual([1, 3]);
  });

  it("salvar cortado que gravou, seguido de reenvio, não acusa conflito", async () => {
    server.update.mockImplementationOnce(savedButCut());
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(PERCENTAGE_FIELD, "4,0");
    await save(1);
    await listReads(2);

    await save(2);

    await formClosed();
    expect(sentVersions()).toEqual([1, 2]);
    expect(screen.queryByText(CHANGED_TEXT)).toBeNull();
  });

  it("salvar cortado que gravou, com a releitura que falhou: o reenvio relê antes e não acusa conflito", async () => {
    server.update.mockImplementationOnce(savedButCut());
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(NAME_FIELD, " Maquininha da loja ");
    server.list.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await save(1);
    await listReads(2);

    await save(2);

    await formClosed();
    expect(sentVersions()).toEqual([1, 2]);
    expect(screen.queryByText(CHANGED_TEXT)).toBeNull();
  });

  it("salvar cortado que gravou e relido, com a leitura antes do reenvio falhando: não acusa conflito", async () => {
    server.update.mockImplementationOnce(savedButCut());
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(PERCENTAGE_FIELD, "4");
    await save(1);
    await listReads(2);
    server.list.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await save(2);

    await formClosed();
    expect(sentVersions()).toEqual([1, 2]);
  });

  it("dois envios cortados, só o primeiro gravado: o terceiro não acusa conflito", async () => {
    server.update
      .mockImplementationOnce(savedButCut())
      .mockImplementationOnce(cutBeforeSaving());
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(PERCENTAGE_FIELD, "4");
    server.list.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await save(1);
    await listReads(2);
    type(PERCENTAGE_FIELD, "4,5");
    server.list.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await save(2);

    await save(3);

    await formClosed();
    expect(sentVersions()).toEqual([1, 1, 2]);
    expect(rows[0]?.rules[0]?.processingFee.percentage).toBe("4.500000");
  });

  it("salvar cortado que gravou e outro aparelho mudou depois: é conflito", async () => {
    server.update.mockImplementationOnce(savedButCut());
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(PERCENTAGE_FIELD, "4");
    await save(1);
    await listReads(2);
    changeElsewhere("5.000000");
    await readAgain();

    await save(2);

    expect(sentVersions()).toEqual([1, 1]);
    expect(await screen.findByText(CHANGED_TEXT)).toBeTruthy();
    expect(rows[0]?.rules[0]?.processingFee.percentage).toBe("5.000000");
  });

  it("outro aparelho volta a um conteúdo já enviado e superado: é conflito", async () => {
    server.update
      .mockImplementationOnce(savedButCut())
      .mockImplementationOnce(savedButCut());
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(PERCENTAGE_FIELD, "4");
    await save(1);
    await listReads(2);
    type(PERCENTAGE_FIELD, "4,5");
    await save(2);
    await listReads(4);
    changeElsewhere("4.000000");
    await readAgain();

    await save(3);

    expect(sentVersions()).toEqual([1, 2, 2]);
    expect(await screen.findByText(CHANGED_TEXT)).toBeTruthy();
    expect(rows[0]?.rules[0]?.processingFee.percentage).toBe("4.000000");
  });

  it("duas edições salvas em sequência na mesma tela não acusam conflito", async () => {
    render(<PaymentProfilesPage />);
    await openEdit("Maquininha");
    type(PERCENTAGE_FIELD, "4");
    await save(1);
    await formClosed();
    await listReads(2);
    await openEdit("Maquininha");
    type(PERCENTAGE_FIELD, "5");

    await save(2);

    await formClosed();
    expect(sentVersions()).toEqual([1, 2]);
    expect(screen.queryByText(CHANGED_TEXT)).toBeNull();
  });
});
