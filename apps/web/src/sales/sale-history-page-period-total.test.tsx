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
import { HISTORY_PERIOD_STATE } from "../dashboard/result-period";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  PERIOD_TOTAL_OFFLINE_NOTICE,
  SCREEN_TOTAL_LABEL,
} from "./sale-history-model";
import { SaleHistoryPage } from "./sale-history-page";

const list = vi.fn();
const periodSummary = vi.fn();
const workspace = vi.hoisted(() => ({ current: null as unknown }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: { periodSummary: () => periodSummary() },
    sale: { list: () => list() },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => workspace.current,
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
const SALE: SaleListEntryReadModel = {
  cancelledAt: null,
  confirmedAt: "2026-06-10T12:00:01.000Z",
  customerId: "00000000-0000-4000-8000-000000000080",
  customerName: "Maria",
  hasReturns: false,
  id: "00000000-0000-4000-8000-000000000001",
  itemCount: 1,
  occurredAt: "2026-06-10T12:00:00.000Z",
  occurredOn: "2026-06-10",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
};
const PAGE = { hasMore: false, sales: [SALE] };
const PERIOD = { from: "2026-06-01", to: "2026-06-15" };

const summary = (netSales: string) => ({
  cards: { netSales, salesCount: 3 },
});

function open(period: typeof PERIOD | null) {
  window.history.replaceState(
    period === null ? null : { [HISTORY_PERIOD_STATE]: period },
    "",
    "/sales/history"
  );
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleHistoryPage />
    </StaticOrganizationProvider>
  );
}

const screenText = () =>
  (document.body.textContent ?? "").replaceAll("\u00A0", " ");

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-06-20T15:00:00Z"), toFake: ["Date"] });
  sessionStorage.clear();
  workspace.current = null;
  list.mockReset().mockResolvedValue(PAGE);
  periodSummary.mockReset().mockResolvedValue(summary("111.00"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o total no fim do Histórico", () => {
  it("sem conexão soma o que está no aparelho, avisa e não pede o total do período", async () => {
    const kept = [
      SALE,
      {
        ...SALE,
        id: "00000000-0000-4000-8000-000000000002",
        totalDue: "15.00",
      },
    ];
    const writer = { recentSalesRows: () => Promise.resolve(kept) };
    workspace.current = { dataVersion: 1, online: false, stores: { writer } };
    open(PERIOD);

    await waitFor(() => expect(screenText()).toContain("R$ 25,00"));

    expect(list).not.toHaveBeenCalled();
    expect(periodSummary).not.toHaveBeenCalled();
    expect(screen.getByText(SCREEN_TOTAL_LABEL)).toBeTruthy();
    expect(screen.getByText(PERIOD_TOTAL_OFFLINE_NOTICE)).toBeTruthy();
  });

  it("enquanto a lista não chega não mostra valor nenhum", () => {
    list.mockReturnValue(new Promise(() => undefined));
    open(null);

    expect(screen.getByText(SCREEN_TOTAL_LABEL)).toBeTruthy();
    expect(screenText()).not.toContain("R$");
  });

  it("Tentar novamente lê de novo também o total do período", async () => {
    list.mockRejectedValueOnce(new Error("rede")).mockResolvedValue(PAGE);
    periodSummary
      .mockResolvedValueOnce(summary("111.00"))
      .mockResolvedValue(summary("222.00"));
    open(PERIOD);

    fireEvent.click(
      await screen.findByRole("button", { name: "Tentar novamente" })
    );

    await waitFor(() => expect(screenText()).toContain("R$ 222,00"));
  });
});
