// @vitest-environment happy-dom

import { isDeepStrictEqual } from "node:util";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { STORE_TODAY_TICK_MS } from "../lib/use-store-today";
import {
  emptyHistoryFilters,
  type HistoryFilters,
  historyLoaded,
  initialHistoryState,
} from "./sale-history-model";
import { SaleHistoryPage } from "./sale-history-page";

const opening = vi.hoisted(() => ({ filters: null as unknown }));
const seen = vi.hoisted(() => ({
  filters: [] as unknown[],
  reads: [] as unknown[],
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none",
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));
vi.mock("./use-history-period-total", () => ({
  useHistoryPeriodTotal: (_organizationId: string, period: unknown) => {
    seen.reads.push(period);
    return { kind: "none" };
  },
}));
vi.mock("./use-sale-history", async () => {
  const { useCallback, useState } = await import("react");
  return {
    useSaleHistory: () => {
      const [filters, setState] = useState(opening.filters as HistoryFilters);
      const setFilters = useCallback(
        (changes: Partial<HistoryFilters>) =>
          setState((previous) => ({ ...previous, ...changes })),
        []
      );
      seen.filters.push(filters);
      return {
        filters,
        listKey: "k",
        loadMore: () => undefined,
        reload: () => undefined,
        reloadVersion: 0,
        setFilters,
        state: historyLoaded(
          initialHistoryState(),
          { hasMore: false, sales: [] },
          "k"
        ),
      };
    },
  };
});

const MANAUS = "America/Manaus";
const AUCKLAND = "Pacific/Auckland";
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: MANAUS,
};
const PERIOD_BUTTON = /^Período/;
const originalZone = process.env.TZ;

/** 23:30 of Dec 31st 2026 in Manaus (UTC-4) is already Jan 1st 2027 in Auckland (UTC+13): two days, two years. */
const STORE_NEW_YEAR_EVE = new Date("2027-01-01T03:30:00.000Z");
const STORE_MIDNIGHT = new Date("2027-01-01T04:00:00.000Z");

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <SaleHistoryPage />
  </StaticOrganizationProvider>
);

const current = () => seen.filters.at(-1) as HistoryFilters;
const pick = (label: string) => {
  fireEvent.click(screen.getByRole("button", { name: PERIOD_BUTTON }));
  fireEvent.click(screen.getByRole("button", { name: label }));
};

beforeEach(() => {
  seen.filters = [];
  seen.reads = [];
  opening.filters = emptyHistoryFilters;
  process.env.TZ = AUCKLAND;
  vi.useFakeTimers({
    now: STORE_NEW_YEAR_EVE,
    toFake: ["Date", "setInterval", "clearInterval"],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (originalZone === undefined) {
    Reflect.deleteProperty(process.env, "TZ");
  } else {
    process.env.TZ = originalZone;
  }
});

describe("o Histórico conta o dia da loja, não o do aparelho", () => {
  it("'Hoje' pede o dia da loja quando o aparelho já está no dia seguinte", () => {
    render(page());
    pick("Hoje");
    expect(current()).toMatchObject({ from: "2026-12-31", to: "2026-12-31" });
  });

  it("'Este mês' termina no dia da loja e começa no primeiro do mês da loja", () => {
    render(page());
    pick("Este mês");
    expect(current()).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("o nome do link do resultado usa o ano do dia da loja", () => {
    opening.filters = {
      ...emptyHistoryFilters,
      from: "2026-12-01",
      to: "2026-12-20",
    };
    render(page());
    expect(
      screen.getByRole("button", {
        name: "Ver o resultado deste período, de 01/12 a 20/12",
      })
    ).toBeTruthy();
  });

  it("o dia vira com a tela aberta: os atalhos contam do dia novo, o período fica e nada é lido de novo", () => {
    render(page());
    pick("Este mês");
    const chosen = current();
    const readsBefore = seen.reads.length;
    expect(
      screen.getByRole("button", {
        name: "Ver o resultado deste período, de 01/12 a 31/12",
      })
    ).toBeTruthy();
    act(() => {
      vi.setSystemTime(STORE_MIDNIGHT);
      vi.advanceTimersByTime(STORE_TODAY_TICK_MS);
    });
    expect(current()).toEqual(chosen);
    expect(
      seen.reads
        .slice(readsBefore)
        .every((read) => isDeepStrictEqual(read, seen.reads[readsBefore - 1]))
    ).toBe(true);
    expect(
      screen.getByRole("button", {
        name: "Ver o resultado deste período, de 01/12/2026 a 31/12/2026",
      })
    ).toBeTruthy();
    pick("Hoje");
    expect(current()).toMatchObject({ from: "2027-01-01", to: "2027-01-01" });
  });
});
