// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { LIST_REFRESH_FAILED_TEXT } from "../lib/list-refresh-text";
import {
  emptyHistoryFilters,
  historyLoaded,
  historyLoadFailed,
  initialHistoryState,
} from "./sale-history-model";
import { SaleHistoryPage } from "./sale-history-page";

const reload = vi.fn();

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));
vi.mock("./use-sale-history", () => ({
  useSaleHistory: () => ({
    filters: emptyHistoryFilters,
    listKey: "k",
    loadMore: () => undefined,
    reload,
    reloadVersion: 0,
    setFilters: () => undefined,
    // the same list read again, and that read failed: the rows stay
    state: historyLoadFailed(
      historyLoaded(initialHistoryState(), { hasMore: false, sales: [] }, "k"),
      new Error("rede"),
      "k"
    ),
  }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

afterEach(cleanup);

describe("o aviso de lista desatualizada do Histórico", () => {
  it("Tentar novamente pede a lista outra vez", () => {
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <SaleHistoryPage />
      </StaticOrganizationProvider>
    );
    expect(screen.getByText(LIST_REFRESH_FAILED_TEXT)).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(reload).toHaveBeenCalledTimes(1);
  });
});
