// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const findPossibleDuplicates = vi.fn();

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      findPossibleDuplicates: (input: unknown) => findPossibleDuplicates(input),
      list: () => Promise.resolve({ customers: [] }),
    },
    sale: {
      getCustomerLink: () =>
        Promise.resolve({
          current: { customerId: null, version: 0 },
          history: [],
          saleId: "77777777-7777-4777-8777-777777777777",
        }),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

const ASSOCIATE = "Associar cliente";
const NEW = "Novo cliente";
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;

afterEach(cleanup);

describe("o cliente parecido dentro da venda", () => {
  it("mostra o telefone como na lista, e o digitado segue como está", async () => {
    findPossibleDuplicates.mockResolvedValue({
      matches: [
        {
          customer: {
            anonymizedAt: null,
            archivedAt: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            email: null,
            id: "b0000000-0000-4000-8000-000000000002",
            name: "Bia Souza",
            notes: null,
            organizationId: "org_1",
            phone: "11900001234",
            status: "active",
            updatedAt: "2026-01-01T00:00:00.000Z",
            version: 1,
          },
          matchedBy: ["phone"],
        },
      ],
    });
    const user = userEvent.setup();
    render(
      <StaticOrganizationProvider
        organization={{
          id: "org_1",
          name: "Loja do teste",
          role: "owner",
          timezone: "America/Sao_Paulo",
        }}
      >
        <SaleCustomerPanel
          headingLevel={2}
          organizationId="org_1"
          saleId="77777777-7777-4777-8777-777777777777"
        />
      </StaticOrganizationProvider>
    );
    await user.click(await screen.findByRole("button", { name: ASSOCIATE }));
    const choice = await screen.findByRole("dialog", { name: ASSOCIATE });
    await waitFor(() =>
      expect(within(choice).queryByText("Carregando clientes…")).toBeNull()
    );
    await user.click(within(choice).getByRole("button", { name: NEW }));
    const form = await screen.findByRole("dialog", { name: NEW });
    const phone = within(form).getByLabelText<HTMLInputElement>(PHONE_LABEL);
    await user.type(within(form).getByLabelText(NAME_LABEL), "Bia");
    await user.type(phone, "11900001234");
    await user.click(
      within(form).getByRole("button", { name: "Cadastrar cliente" })
    );

    const candidate = await within(form).findByRole("listitem");
    expect(candidate.querySelector("p")?.textContent).toBe("(11) 90000-1234");
    expect(phone.value).toBe("11900001234");
    expect(findPossibleDuplicates).toHaveBeenCalledWith(
      expect.objectContaining({ phone: "11900001234" })
    );
  });
});
