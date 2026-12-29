// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleListEntryReadModel,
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

const api = vi.hoisted(() => ({
  customers: vi.fn(),
  local: { current: null as unknown },
  sales: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: { list: api.customers },
    sale: { list: api.sales },
  },
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none",
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => api.local.current,
}));
vi.mock("../sales/pending-sales", () => ({ usePendingSales: () => [] }));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { clearSessionCaches } from "../offline/runtime/leave-browser";
import {
  armHistoryReturn,
  rememberHistoryReturn,
} from "../sales/history-return";
import { SaleHistoryPage } from "../sales/sale-history-page";
import { CustomersPage } from "./customers-page";
import { toLocalCustomerRow } from "./local-customers";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const ANA_ID = "0199c2d0-0000-7000-8000-000000000071";
const MARIANA_ID = "0199c2d0-0000-7000-8000-000000000072";
const SALE_ID = "0199c2d0-0000-7000-8000-000000000101";
const PILL = "Cliente: Ana, editar";
const EDIT_PILL = { name: PILL };
const REMOVE_PILL = { name: "Tirar o filtro Cliente" };

const ana: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: ANA_ID,
  lastPurchaseOn: "2026-10-14",
  name: "Ana",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};

const sale = (
  id: string,
  customerId: string | null,
  customerName: string | null
): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:00.000Z",
  customerId,
  customerName,
  hasReturns: false,
  id,
  itemCount: 1,
  occurredAt: "2026-10-14T12:00:00.000Z",
  occurredOn: "2026-10-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
});

const inStore = (page: React.ReactNode) =>
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      {page}
    </StaticOrganizationProvider>
  );

const lastRequest = () => api.sales.mock.calls.at(-1)?.[0];

async function viewPurchases() {
  inStore(<CustomersPage />);
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Ana" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Ver compras" })
  );
  cleanup();
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/customers");
  api.local.current = null;
  api.customers.mockReset().mockResolvedValue({ customers: [ana] });
  api.sales.mockReset().mockResolvedValue({
    hasMore: false,
    sales: [sale(SALE_ID, ANA_ID, "Ana")],
  });
});

afterEach(cleanup);

describe('"Ver compras" abre o Histórico daquele cliente', () => {
  it("pede as vendas pelo identificador, sem nome nem período, e mostra a pílula com o nome", async () => {
    await viewPurchases();
    inStore(<SaleHistoryPage />);

    expect(await screen.findByRole("button", EDIT_PILL)).toBeTruthy();
    expect(lastRequest()).toEqual({
      customerId: ANA_ID,
      limit: 50,
      offset: 0,
      organizationId: ORGANIZATION.id,
    });
  });

  it("nem o nome nem o identificador vão para o endereço ou para a entrada do navegador", async () => {
    await viewPurchases();
    expect(window.location.pathname).toBe("/sales/history");
    expect(window.location.search + window.location.hash).toBe("");
    expect(window.history.state).toBeNull();
  });

  it("a saída apaga o cliente guardado: a próxima pessoa abre o Histórico sem filtro", async () => {
    await viewPurchases();
    expect(JSON.stringify({ ...window.sessionStorage })).toContain(ANA_ID);
    clearSessionCaches();
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(ANA_ID);
    inStore(<SaleHistoryPage />);
    await waitFor(() => expect(api.sales).toHaveBeenCalled());
    expect(lastRequest()).not.toHaveProperty("customerId");
    expect(screen.queryByRole("button", EDIT_PILL)).toBeNull();
  });

  it("vale para uma abertura: abrir o Histórico de novo pelo menu mostra tudo", async () => {
    await viewPurchases();
    inStore(<SaleHistoryPage />);
    await screen.findByRole("button", EDIT_PILL);
    cleanup();
    inStore(<SaleHistoryPage />);
    await waitFor(() => expect(lastRequest()).not.toHaveProperty("customerId"));
  });

  it("editar a pílula volta à busca por nome, mesmo sem mudar o texto", async () => {
    await viewPurchases();
    inStore(<SaleHistoryPage />);
    fireEvent.click(await screen.findByRole("button", EDIT_PILL));
    fireEvent.click(await screen.findByRole("button", { name: "Pronto" }));

    await waitFor(() =>
      expect(lastRequest()).toMatchObject({ customerQuery: "Ana" })
    );
    expect(lastRequest()).not.toHaveProperty("customerId");
  });

  it("escolher uma situação na barra mantém o cliente", async () => {
    await viewPurchases();
    inStore(<SaleHistoryPage />);
    await screen.findByRole("button", EDIT_PILL);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Filtrar" }));
    await user.click(await screen.findByRole("menuitem", { name: "Situação" }));
    await user.click(await screen.findByRole("button", { name: "Canceladas" }));

    await waitFor(() =>
      expect(lastRequest()).toMatchObject({
        customerId: ANA_ID,
        status: "cancelled",
      })
    );
    expect(screen.getByRole("button", EDIT_PILL)).toBeTruthy();
  });

  it("tirar a pílula mostra tudo", async () => {
    await viewPurchases();
    inStore(<SaleHistoryPage />);
    fireEvent.click(await screen.findByRole("button", REMOVE_PILL));

    await waitFor(() =>
      expect(lastRequest()).toEqual({
        limit: 50,
        offset: 0,
        organizationId: ORGANIZATION.id,
      })
    );
  });

  it('sem resultado diz a frase de sempre e "Limpar filtros" tira o cliente', async () => {
    api.sales.mockResolvedValue({ hasMore: false, sales: [] });
    await viewPurchases();
    inStore(<SaleHistoryPage />);
    expect(
      await screen.findByText("Nenhuma venda encontrada com estes filtros.")
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    await waitFor(() => expect(lastRequest()).not.toHaveProperty("customerId"));
    expect(lastRequest()).not.toHaveProperty("customerQuery");
  });

  it('"Voltar" do detalhe mantém o cliente', async () => {
    await viewPurchases();
    inStore(<SaleHistoryPage />);
    fireEvent.click(await screen.findByRole("link"));
    cleanup();
    armHistoryReturn(window.sessionStorage, SALE_ID);
    // the "Voltar" of the detail is a new step of the history, not the one the sale was opened from
    window.history.pushState(null, "", "/sales/history");
    api.sales.mockClear();

    inStore(<SaleHistoryPage />);
    expect(await screen.findByRole("button", EDIT_PILL)).toBeTruthy();
    expect(lastRequest()).toMatchObject({ customerId: ANA_ID });
  });

  it("sem conexão, mostra as vendas guardadas daquele cliente e não as de um nome que contém o dele", async () => {
    await viewPurchases();
    api.local.current = {
      dataVersion: 1,
      online: false,
      stores: {
        writer: {
          recentSalesRows: () =>
            Promise.resolve([
              sale(SALE_ID, ANA_ID, "Ana"),
              sale(
                "0199c2d0-0000-7000-8000-000000000102",
                MARIANA_ID,
                "Mariana"
              ),
              sale("0199c2d0-0000-7000-8000-000000000103", null, null),
            ]),
        },
      },
    };
    const { container } = inStore(<SaleHistoryPage />);

    expect(await screen.findByText("1 venda")).toBeTruthy();
    expect(
      [...container.querySelectorAll("[data-sale-id]")].map((row) =>
        row.getAttribute("data-sale-id")
      )
    ).toEqual([SALE_ID]);
    expect(api.sales).not.toHaveBeenCalled();
  });

  it("sai de Clientes também sem conexão, com o cliente lido da cópia do aparelho", async () => {
    api.local.current = {
      dataVersion: 1,
      online: false,
      stores: {
        outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
        writer: {
          recentSalesRows: () =>
            Promise.resolve([sale(SALE_ID, ANA_ID, "Ana")]),
          rows: () => Promise.resolve([toLocalCustomerRow(ana)]),
        },
      },
    };
    await viewPurchases();
    inStore(<SaleHistoryPage />);
    expect(await screen.findByRole("button", EDIT_PILL)).toBeTruthy();
    expect(await screen.findByText("1 venda")).toBeTruthy();
    expect(api.customers).not.toHaveBeenCalled();
    expect(api.sales).not.toHaveBeenCalled();
  });

  it("quem não lê vendas não vê o item", async () => {
    render(
      <StaticOrganizationProvider
        organization={{ ...ORGANIZATION, role: "staff" }}
      >
        <CustomersPage />
      </StaticOrganizationProvider>
    );
    await userEvent
      .setup()
      .click(
        await screen.findByRole("button", { name: "Mais ações para Ana" })
      );
    await screen.findByRole("menuitem", { name: "Arquivar" });
    expect(screen.queryByRole("menuitem", { name: "Ver compras" })).toBeNull();
  });

  it("um retorno guardado sem o identificador (a versão anterior do app) segue como busca por nome", async () => {
    rememberHistoryReturn(window.sessionStorage, ORGANIZATION.id, SALE_ID, {
      filters: { customer: "Ana", from: "", query: "", status: "", to: "" },
      scrollY: 0,
    });
    armHistoryReturn(window.sessionStorage, SALE_ID);
    inStore(<SaleHistoryPage />);
    await waitFor(() =>
      expect(lastRequest()).toMatchObject({ customerQuery: "Ana" })
    );
    expect(lastRequest()).not.toHaveProperty("customerId");
  });
});
