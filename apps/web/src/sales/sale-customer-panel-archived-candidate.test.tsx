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
import { SaleCustomerPanel } from "./sale-customer-panel";

const api = vi.hoisted(() => ({
  findPossibleDuplicates: vi.fn(),
  get: vi.fn(),
  getCustomerLink: vi.fn(),
  list: vi.fn(),
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      findPossibleDuplicates: api.findPossibleDuplicates,
      get: api.get,
      list: api.list,
    },
    sale: { getCustomerLink: api.getCustomerLink },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const NEW = "Novo cliente";
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const REFUSAL =
  "Arquivado não recebe venda. Para usar este cadastro, restaure-o em Clientes.";

function customer(
  id: string,
  name: string,
  status: "active" | "archived"
): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: status === "archived" ? "2026-02-01T00:00:00.000Z" : null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: null,
    id,
    name,
    notes: null,
    organizationId,
    phone: "11900001234",
    status,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

const ACTIVE = customer(
  "b0000000-0000-4000-8000-000000000002",
  "Bia Souza",
  "active"
);
const ARCHIVED = customer(
  "d0000000-0000-4000-8000-000000000004",
  "Bia Antiga",
  "archived"
);

async function similarCustomers(
  currentCustomerId: string | null,
  matches: CustomerReadModel[]
) {
  api.getCustomerLink.mockResolvedValue({
    current: {
      customerId: currentCustomerId,
      version: currentCustomerId === null ? 0 : 1,
    },
    history: [],
    saleId,
  });
  api.findPossibleDuplicates.mockResolvedValue({
    matches: matches.map((match) => ({
      customer: match,
      matchedBy: ["phone"],
    })),
  });
  const user = userEvent.setup();
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <SaleCustomerPanel
        headingLevel={2}
        organizationId={organizationId}
        saleId={saleId}
      />
    </StaticOrganizationProvider>
  );
  const action = currentCustomerId ? "Trocar cliente" : "Associar cliente";
  await user.click(await screen.findByRole("button", { name: action }));
  const choice = await screen.findByRole("dialog", { name: action });
  await waitFor(() =>
    expect(within(choice).queryByText("Carregando clientes…")).toBeNull()
  );
  await user.click(within(choice).getByRole("button", { name: NEW }));
  const form = await screen.findByRole("dialog", { name: NEW });
  await user.type(within(form).getByLabelText(NAME_LABEL), "Bia");
  await user.type(within(form).getByLabelText(PHONE_LABEL), "11900001234");
  await user.click(
    within(form).getByRole("button", { name: "Cadastrar cliente" })
  );
  await within(form).findByRole("heading", {
    name: "Já existe cliente parecido",
  });
  return within(form);
}

const candidate = (form: ReturnType<typeof within>, name: string) => {
  const item = form.getByText(name).closest("li");
  if (!item) {
    throw new Error(`${name} is not among the similar customers`);
  }
  return within(item);
};

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ customers: [ACTIVE] });
  api.get.mockResolvedValue(ARCHIVED);
});

afterEach(cleanup);

describe("o cliente parecido arquivado dentro da venda", () => {
  it("diz por que não pode ser usado e deixa só 'Criar mesmo assim'", async () => {
    const form = await similarCustomers(null, [ARCHIVED, ACTIVE]);
    const archived = candidate(form, "Bia Antiga");

    expect(archived.getByText(REFUSAL)).toBeTruthy();
    expect(archived.queryByRole("button")).toBeNull();
    expect(
      form.getByRole("button", { name: "Criar mesmo assim" })
    ).toBeTruthy();
    expect(candidate(form, "Bia Souza").queryByText(REFUSAL)).toBeNull();
  });

  it("não diz nada sobre o arquivado que a venda já tem", async () => {
    const form = await similarCustomers(ARCHIVED.id, [ARCHIVED]);
    const current = candidate(form, "Bia Antiga");

    expect(current.getByText("Arquivado")).toBeTruthy();
    expect(current.queryByText(REFUSAL)).toBeNull();
    expect(current.queryByRole("button")).toBeNull();
  });

  it("não diz nada sobre o ativo que a venda já tem", async () => {
    api.get.mockResolvedValue(ACTIVE);
    const form = await similarCustomers(ACTIVE.id, [ACTIVE]);

    expect(form.queryByText(REFUSAL)).toBeNull();
  });
});
