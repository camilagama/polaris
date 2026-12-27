// @vitest-environment happy-dom
import type {
  PaymentProfileReadModel,
  PaymentProfileRuleInput,
} from "@polaris/contracts";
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
const EDIT_CONFLICT_TEXT =
  "Esta forma de receber foi alterada em outro lugar. O que você digitou foi mantido; confira e salve de novo.";
const LIST_CONFLICT_TEXT =
  "Esta forma de receber foi alterada em outro lugar. A lista foi atualizada.";
const NOT_READ_TEXT =
  "Esta forma de receber foi alterada em outro lugar. Atualize a lista e tente novamente.";
const NAME_FIELD = "Nome da forma de receber";
const PERCENTAGE_FIELD = "Porcentagem sobre a venda";
const DAYS_FIELD = "Cai na conta em quantos dias";
const SAVE = { name: "Salvar alterações" };
const DISCARD_ASK = "Descartar o que você preencheu?";
const ROW_ACTIONS = /^Mais ações para/;
const ACTION_ITEMS = {
  Arquivar: /^Arquivar forma de receber/,
  Editar: /^Editar forma de receber/,
};

function percentageRule(id: string, percentage: string) {
  return {
    anticipationFee: NO_FEE,
    expectedSettlementDays: 1,
    id,
    installmentPlan: null,
    installments: null,
    method: "debit_card" as const,
    processingFee: {
      fixedAmount: null,
      mode: "percentage" as const,
      percentage,
    },
  };
}

const maquininha: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  rules: [percentageRule("rule-1", "3.000000")],
  status: "active",
  updatedAt: AT,
  version: 1,
};

let row = maquininha;

interface Update {
  expectedVersion: number;
  name: string;
  rules: PaymentProfileRuleInput[];
}

/** A write on an old version changes nothing, and a percentage comes back with six decimals. */
function update(input: Update) {
  if (row.version !== input.expectedVersion) {
    return Promise.reject({ code: "CONFLICT" });
  }
  row = {
    ...row,
    name: input.name,
    rules: input.rules.map((rule, index) => ({
      ...percentageRule(
        `saved-${index}`,
        Number(rule.processingFee.percentage).toFixed(6)
      ),
      expectedSettlementDays: rule.expectedSettlementDays ?? null,
    })),
    version: row.version + 1,
  };
  return Promise.resolve({ changed: true, profile: row });
}

function changeElsewhere(changes: { name?: string; percentage?: string }) {
  row = {
    ...row,
    name: changes.name ?? row.name,
    rules: changes.percentage
      ? [percentageRule("elsewhere", changes.percentage)]
      : row.rules,
    version: row.version + 1,
  };
}

const field = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const sent = (call: number) => server.update.mock.calls[call]?.[0] as Update;
const sentPercentage = (call: number) =>
  sent(call).rules[0]?.processingFee.percentage;
const formClosed = () =>
  waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());

async function chooseAction(action: keyof typeof ACTION_ITEMS) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: ROW_ACTIONS }));
  await user.click(
    await screen.findByRole("menuitem", {
      name: ACTION_ITEMS[action],
    })
  );
}

async function openEdit() {
  await chooseAction("Editar");
  await screen.findByLabelText(NAME_FIELD);
}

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

describe("Formas de receber: depois do aviso, o campo não mexido mostra o valor novo", {
  timeout: 30_000,
}, () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    row = maquininha;
    server.list.mockImplementation(() => Promise.resolve({ profiles: [row] }));
    server.update.mockImplementation(update);
  });
  afterEach(cleanup);

  it("a taxa mudada em outro aparelho aparece no campo e o segundo salvar a leva junto do nome digitado", async () => {
    render(<PaymentProfilesPage />);
    await openEdit();
    type(NAME_FIELD, "Maquininha da loja");
    changeElsewhere({ percentage: "4.000000" });

    await save(1);

    expect(await screen.findByText(EDIT_CONFLICT_TEXT)).toBeTruthy();
    expect(field(NAME_FIELD).value).toBe("Maquininha da loja");
    expect(field(PERCENTAGE_FIELD).value).toBe("4");

    await save(2);

    await formClosed();
    expect(sent(1).expectedVersion).toBe(2);
    expect(sent(1).name).toBe("Maquininha da loja");
    expect(sentPercentage(1)).toBe("4");
    expect(row.rules[0]?.processingFee.percentage).toBe("4.000000");
  });

  it("o rascunho guardado por Esc e reaberto também recebe a taxa nova depois do aviso", async () => {
    render(<PaymentProfilesPage />);
    await openEdit();
    type(NAME_FIELD, "Maquininha da loja");
    await dismiss();
    changeElsewhere({ percentage: "4.000000" });
    await openEdit();

    await save(1);
    await screen.findByText(EDIT_CONFLICT_TEXT);
    expect(field(PERCENTAGE_FIELD).value).toBe("4");
    await dismiss();
    await openEdit();
    expect(field(NAME_FIELD).value).toBe("Maquininha da loja");
    expect(field(PERCENTAGE_FIELD).value).toBe("4");

    await save(2);

    await formClosed();
    expect(sent(1).expectedVersion).toBe(2);
    expect(sentPercentage(1)).toBe("4");
    expect(row.rules[0]?.processingFee.percentage).toBe("4.000000");
  });

  it("quem mexeu nas taxas fica com as suas, e o nome não mexido mostra o novo", async () => {
    render(<PaymentProfilesPage />);
    await openEdit();
    type(PERCENTAGE_FIELD, "2,5");
    changeElsewhere({ name: "Maquininha azul", percentage: "4.000000" });

    await save(1);
    await screen.findByText(EDIT_CONFLICT_TEXT);

    expect(field(NAME_FIELD).value).toBe("Maquininha azul");
    expect(field(PERCENTAGE_FIELD).value).toBe("2,5");

    await save(2);

    await formClosed();
    expect(sent(1).name).toBe("Maquininha azul");
    expect(sentPercentage(1)).toBe("2.5");
  });

  it("mexer só no prazo mantém o bloco inteiro de taxas e prazos como digitado", async () => {
    render(<PaymentProfilesPage />);
    await openEdit();
    type(DAYS_FIELD, "30");
    changeElsewhere({ percentage: "4.000000" });

    await save(1);
    await screen.findByText(EDIT_CONFLICT_TEXT);

    expect(field(DAYS_FIELD).value).toBe("30");
    expect(field(PERCENTAGE_FIELD).value).toBe("3");
  });

  it("espaço nas pontas do nome e a mesma taxa escrita de outro jeito não contam como mexidos", async () => {
    render(<PaymentProfilesPage />);
    await openEdit();
    type(NAME_FIELD, " Maquininha ");
    type(PERCENTAGE_FIELD, "3,00");
    changeElsewhere({ name: "Maquininha azul", percentage: "4.000000" });

    await save(1);
    await screen.findByText(EDIT_CONFLICT_TEXT);

    expect(field(NAME_FIELD).value).toBe("Maquininha azul");
    expect(field(PERCENTAGE_FIELD).value).toBe("4");
  });

  it("o que se digita com o salvar em andamento fica como digitado", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    server.update.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        })
    );
    render(<PaymentProfilesPage />);
    await openEdit();
    fireEvent.click(screen.getByRole("button", SAVE));
    await waitFor(() => expect(server.update).toHaveBeenCalledTimes(1));
    type(NAME_FIELD, "Maquininha da loja");
    changeElsewhere({ name: "Maquininha azul", percentage: "4.000000" });

    refuse({ code: "CONFLICT" });
    await screen.findByText(EDIT_CONFLICT_TEXT);

    expect(field(NAME_FIELD).value).toBe("Maquininha da loja");
    expect(field(PERCENTAGE_FIELD).value).toBe("4");
  });

  it("sem nada digitado, o formulário relido não se diz alterado: Cancelar fecha sem perguntar", async () => {
    render(<PaymentProfilesPage />);
    await openEdit();
    changeElsewhere({ name: "Maquininha azul", percentage: "4.000000" });
    await save(1);
    await screen.findByText(EDIT_CONFLICT_TEXT);

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByText(DISCARD_ASK)).toBeNull();
    await formClosed();
  });

  it("sem nada digitado, Esc depois do aviso não guarda rascunho: reabrir mostra a linha de agora", async () => {
    render(<PaymentProfilesPage />);
    await openEdit();
    changeElsewhere({ percentage: "4.000000" });
    await save(1);
    await screen.findByText(EDIT_CONFLICT_TEXT);
    await dismiss();
    changeElsewhere({ percentage: "5.000000" });
    fireEvent.click(
      await screen.findByRole("button", { name: "Nova forma de receber" })
    );
    type(NAME_FIELD, "Boleto");
    server.create.mockResolvedValue({});
    fireEvent.click(
      screen.getByRole("button", { name: "Criar forma de receber" })
    );
    await formClosed();
    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(3));

    await openEdit();

    expect(field(PERCENTAGE_FIELD).value).toBe("5");
  });

  it("com a releitura que falhou, nem campo nem versão mudam", async () => {
    render(<PaymentProfilesPage />);
    await openEdit();
    type(NAME_FIELD, "Maquininha da loja");
    changeElsewhere({ percentage: "4.000000" });
    server.list.mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" });

    await save(1);
    await screen.findByText(NOT_READ_TEXT);

    expect(field(PERCENTAGE_FIELD).value).toBe("3");

    await save(2);

    expect(sent(1).expectedVersion).toBe(1);
  });

  it("forma arquivada em outro aparelho não manda salvar de novo, que o servidor sempre recusa", async () => {
    render(<PaymentProfilesPage />);
    await openEdit();
    type(NAME_FIELD, "Maquininha da loja");
    row = { ...row, archivedAt: AT, status: "archived", version: 2 };
    server.update.mockRejectedValueOnce({ code: "CONFLICT" });

    await save(1);

    expect(await screen.findByText(LIST_CONFLICT_TEXT)).toBeTruthy();
    expect(screen.queryByText(EDIT_CONFLICT_TEXT)).toBeNull();
    expect(field(NAME_FIELD).value).toBe("Maquininha da loja");
  });

  it("arquivar recusado por conflito mostra a frase da lista", async () => {
    server.archive.mockRejectedValueOnce({ code: "CONFLICT" });
    render(<PaymentProfilesPage />);

    await chooseAction("Arquivar");

    expect(await screen.findByText(LIST_CONFLICT_TEXT)).toBeTruthy();
    expect(screen.queryByText(EDIT_CONFLICT_TEXT)).toBeNull();
  });
});
