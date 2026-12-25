// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleHistoryPage } from "./sale-history-page";

const list = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { list: () => list() } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));

// the whole page mounts here: on a busy machine the first answer takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const sale = (n: number): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-06-10T12:00:01.000Z",
  customerId: `00000000-0000-4000-8000-00000000008${n}`,
  customerName: `Cliente ${n}`,
  hasReturns: false,
  id: `00000000-0000-4000-8000-00000000000${n}`,
  itemCount: 1,
  occurredAt: "2026-06-10T12:00:00.000Z",
  occurredOn: "2026-06-10",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
});

const RETRY = { name: "Tentar novamente" };
const MORE = { name: "Carregar mais" };

function open() {
  window.history.replaceState(null, "", "/sales/history");
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleHistoryPage />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  sessionStorage.clear();
  list.mockReset();
});

afterEach(cleanup);

describe("ler de novo o Histórico depois de uma falha", () => {
  it("Tentar novamente da primeira leitura traz as vendas", async () => {
    list
      .mockRejectedValueOnce(new Error("rede"))
      .mockResolvedValue({ hasMore: false, sales: [sale(1)] });
    open();

    fireEvent.click(await screen.findByRole("button", RETRY));

    expect(await screen.findByText("Cliente 1")).toBeTruthy();
  });

  it("quando Carregar mais falha e o segundo toque dá certo, o foco vai à primeira venda nova", async () => {
    list
      .mockResolvedValueOnce({ hasMore: true, sales: [sale(1)] })
      .mockRejectedValueOnce(new Error("rede"))
      .mockResolvedValue({ hasMore: true, sales: [sale(2)] });
    open();
    const button = await screen.findByRole("button", MORE);
    button.focus();
    fireEvent.click(button);
    await screen.findByRole("alert");
    expect(document.activeElement).toBe(button);

    fireEvent.click(button);

    const added = (await screen.findByText("Cliente 2")).closest("a");
    await waitFor(() => expect(document.activeElement).toBe(added));
  });
});
