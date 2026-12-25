// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { rememberCustomerPurchases } from "./history-return";
import { SaleHistoryPage } from "./sale-history-page";

const mocks = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { list: mocks.list, periodTotal: vi.fn() } },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));
vi.mock("./use-history-period-total", () => ({
  useHistoryPeriodTotal: () => ({ kind: "none" }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
} as never;
const CUSTOMER = {
  id: "0199c2d0-0000-7000-8000-00000000c001",
  name: "Maria Silva",
};
const NAMESAKE = "Maria Silva Souza";
const NOW = new Date("2026-11-14T15:00:00.000Z");
const PERIOD = /^Período/;

const sale = (n: number, customerName: string): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-11-14T12:00:01.000Z",
  customerId: null,
  customerName,
  hasReturns: false,
  id: `00000000-0000-4000-8000-00000000000${n}`,
  itemCount: 1,
  occurredAt: "2026-11-14T12:00:00.000Z",
  occurredOn: "2026-11-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
});

interface ListInput {
  customerId?: string;
  occurredFrom?: string;
}

/** By ID the server answers this customer alone; by name it would also bring whoever has the name inside theirs. */
function answer(input: ListInput) {
  const sales =
    input.customerId === CUSTOMER.id
      ? [sale(1, CUSTOMER.name)]
      : [sale(1, CUSTOMER.name), sale(2, NAMESAKE)];
  return Promise.resolve({ hasMore: false, sales });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.sessionStorage.clear();
  mocks.list.mockReset();
  mocks.list.mockImplementation(answer);
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("o Histórico aberto por Ver compras", () => {
  it("trocar o período continua mostrando só as vendas daquele cliente", async () => {
    rememberCustomerPurchases(
      window.sessionStorage,
      "0199c2d0-0000-7000-8000-00000000a001",
      CUSTOMER
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <SaleHistoryPage />
      </StaticOrganizationProvider>
    );
    expect(await screen.findByText(CUSTOMER.name)).toBeTruthy();
    expect(screen.queryByText(NAMESAKE)).toBeNull();

    await user.click(screen.getByRole("button", { name: PERIOD }));
    await user.click(await screen.findByRole("button", { name: "7 dias" }));

    await waitFor(() =>
      expect(mocks.list.mock.lastCall?.[0]).toMatchObject({
        occurredFrom: "2026-11-08",
      })
    );
    expect(await screen.findByText(CUSTOMER.name)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(NAMESAKE)).toBeNull());
    expect(mocks.list.mock.lastCall?.[0].customerId).toBe(CUSTOMER.id);
    // the whole page with the calendar open takes over 5 s on a loaded machine
  }, 30_000);
});
