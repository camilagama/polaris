// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HistoryFiltersBar, HistoryPeriodPicker } from "./sale-history-filters";
import {
  emptyHistoryFilters,
  type HistoryFilters,
  historyListRequest,
} from "./sale-history-model";

// the pill that leaves is taken out at once, with no exit animation left running between cases
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none",
}));

const TODAY = "2026-11-20";
const PERIOD_BUTTON = /^Período/;
const PERIOD_TO_14 = /^Período: .*14\/10.*, editar$/;
const PERIOD_TO_31 = /^Período: .*31\/10.*, editar$/;
const QUERY_PILL = "Produto vendido: camiseta";
const QUERY_PILL_EDITABLE = "Produto vendido: camiseta, editar";
const noop = () => undefined;

afterEach(cleanup);

function bar(offline: boolean) {
  return (
    <HistoryFiltersBar
      filters={{ ...emptyHistoryFilters, query: "camiseta" }}
      offline={offline}
      onChange={noop}
      onClearAll={noop}
      today={TODAY}
    />
  );
}

describe("a conexão muda com o Histórico aberto", () => {
  it("cai: a pílula do Produto vendido deixa de ser editável e diz o motivo", () => {
    const view = render(bar(false));
    expect(
      screen.getByRole("button", { name: QUERY_PILL_EDITABLE })
    ).toBeTruthy();

    view.rerender(bar(true));

    expect(
      screen.queryByRole("button", { name: QUERY_PILL_EDITABLE })
    ).toBeNull();
    const pill = screen.getByRole("button", { name: QUERY_PILL });
    expect(pill.getAttribute("aria-disabled")).toBe("true");
    const reason = pill.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(reason)?.textContent).toBe(
      "Precisa de conexão"
    );
  });

  it("volta: a pílula volta a ser editável", () => {
    const view = render(bar(true));

    view.rerender(bar(false));

    expect(
      screen.getByRole("button", { name: QUERY_PILL_EDITABLE })
    ).toBeTruthy();
    expect(screen.queryByText("Precisa de conexão")).toBeNull();
  });
});

const CHOSEN: HistoryFilters = {
  ...emptyHistoryFilters,
  customer: "Maria",
  customerId: "00000000-0000-4000-8000-000000000090",
  query: "camiseta",
  status: "confirmed",
};

/** Holds the filters as the page does: a setter that never changes identity and merges what the bar sends. */
function Screen({ seen }: { seen: (filters: HistoryFilters) => void }) {
  const [filters, setFilters] = useState(CHOSEN);
  const merge = useCallback(
    (changes: Partial<HistoryFilters>) =>
      setFilters((current) => ({ ...current, ...changes })),
    []
  );
  seen(filters);
  return (
    <HistoryFiltersBar
      filters={filters}
      offline={false}
      onChange={merge}
      onClearAll={noop}
      today={TODAY}
    />
  );
}

describe("o cliente escolhido em Ver compras", () => {
  it("continua sendo aquele cliente depois de tirar um filtro e depois outro", () => {
    const seen = vi.fn<(filters: HistoryFilters) => void>();
    render(<Screen seen={seen} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Tirar o filtro Situação" })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Tirar o filtro Produto vendido" })
    );

    const filters = seen.mock.lastCall?.[0] as HistoryFilters;
    expect(historyListRequest("org", filters, 0)).toEqual({
      customerId: CHOSEN.customerId,
      limit: 50,
      offset: 0,
      organizationId: "org",
    });
  });
});

function period(to: string) {
  return (
    <HistoryPeriodPicker
      filters={{ ...emptyHistoryFilters, from: "2026-10-01", to }}
      onChange={noop}
      today={TODAY}
    />
  );
}

describe("o período do Histórico", () => {
  it("só o fim muda: o botão passa a dizer o fim novo", () => {
    const view = render(period("2026-10-14"));
    expect(screen.getByRole("button", { name: PERIOD_TO_14 })).toBeTruthy();

    view.rerender(period("2026-10-31"));

    expect(screen.getByRole("button", { name: PERIOD_TO_31 })).toBeTruthy();
  });

  it('"Limpar" tira as duas datas', () => {
    const onChange = vi.fn();
    render(
      <HistoryPeriodPicker
        filters={{
          ...emptyHistoryFilters,
          from: "2026-10-01",
          to: "2026-10-14",
        }}
        onChange={onChange}
        today={TODAY}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: PERIOD_BUTTON }));

    fireEvent.click(screen.getByRole("button", { name: "Limpar" }));

    expect(onChange.mock.calls).toEqual([[{ from: "", to: "" }]]);
  });
});
