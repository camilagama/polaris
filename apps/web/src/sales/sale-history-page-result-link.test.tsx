// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readNavigationState } from "../app-shell/address";
import {
  HISTORY_PERIOD_STATE,
  RESULT_PERIOD_STATE,
} from "../dashboard/result-period";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { armHistoryReturn, rememberHistoryReturn } from "./history-return";
import { SaleHistoryPage } from "./sale-history-page";

const list = vi.fn();
const periodSummary = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: { periodSummary: () => periodSummary() },
    sale: { list: () => list() },
  },
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SALE_ID = "00000000-0000-4000-8000-000000000001";
const PERIOD_PILL = { name: /^Período/ };
const RESULT_LINK = { name: /^Ver o resultado deste período/ };

function open(period: { from: string; to: string } | null) {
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

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-06-20T15:00:00Z"), toFake: ["Date"] });
  sessionStorage.clear();
  list.mockReset().mockResolvedValue({ hasMore: false, sales: [] });
  periodSummary.mockReset().mockReturnValue(new Promise(() => undefined));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o link do Histórico para o Resultado", () => {
  it("abre o Resultado no mesmo período da lista", () => {
    open({ from: "2026-06-01", to: "2026-06-15" });

    fireEvent.click(screen.getByRole("button", RESULT_LINK));

    expect(window.location.pathname).toBe("/dashboard");
    expect(readNavigationState(RESULT_PERIOD_STATE)).toEqual({
      from: "2026-06-01",
      to: "2026-06-15",
    });
  });

  it("não aparece num período maior do que o Resultado lê", () => {
    // the picker of the Histórico takes such a period, and "Voltar" of a sale gives it back
    rememberHistoryReturn(sessionStorage, ORGANIZATION.id, SALE_ID, {
      filters: {
        customer: "",
        from: "2024-01-01",
        query: "",
        status: "",
        to: "2026-06-15",
      },
      scrollY: 0,
    });
    armHistoryReturn(sessionStorage, SALE_ID);
    open(null);

    expect(screen.getByRole("button", PERIOD_PILL).textContent).toContain(
      "2024"
    );
    expect(screen.queryByRole("button", RESULT_LINK)).toBeNull();
  });
});
