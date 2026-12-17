// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { useEffect, useMemo } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORE_TODAY_TICK_MS } from "../lib/use-store-today";
import { DashboardPage } from "./dashboard-page";
import type { Period } from "./result-period";

/**
 * The Resultado left open at the turn of the store's day: the day of the page follows the clock when it turns, the
 * shortcuts count from it, and the server's day stays the one that rules while the clock only disagrees with it.
 */

const reads: Period[] = [];
const server = { offsetMs: 0 };
const clock = { ms: 0 };

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useRuntimeSnapshot: () => null,
}));
vi.mock("./use-goals", () => ({
  useGoals: () => ({
    reload: () => undefined,
    state: { error: null, goals: [], isLoading: true },
  }),
}));
vi.mock("./use-period-summary", () => ({
  useComparisonReads: () => ({ comparison: null, salesComparison: null }),
  usePeriodSummary: (_organization: string, period: Period) => {
    const { from, to } = period;
    useEffect(() => {
      reads.push({ from, to });
    }, [from, to]);
    const summary = useMemo(
      () => ({
        generatedAt: new Date(clock.ms + server.offsetMs).toISOString(),
        period: { from, to },
        quality: { level: "no_data" },
      }),
      [from, to]
    );
    return {
      refresh: () => undefined,
      state: {
        error: null,
        isLoading: false,
        serverFailed: false,
        source: "server",
        summary,
      },
    };
  },
}));

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function open(address: string, now: string, serverOffsetMs = 0) {
  clock.ms = new Date(now).getTime();
  vi.setSystemTime(clock.ms);
  server.offsetMs = serverOffsetMs;
  window.history.replaceState(null, "", address);
  return render(<DashboardPage />);
}

function passTime(ms: number) {
  act(() => {
    clock.ms += ms;
    vi.setSystemTime(clock.ms);
    vi.advanceTimersByTime(STORE_TODAY_TICK_MS);
  });
}

const updatedBesideTitle = () =>
  document.querySelector("header span")?.textContent;
const updatedForReader = () =>
  document.getElementById("dashboard-updated")?.textContent;

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-14T15:00:00.000Z"),
    toFake: ["Date", "setInterval", "clearInterval"],
  });
  reads.length = 0;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Resultado: a virada do dia com a tela aberta", () => {
  it("Este mês na virada do mês passa ao mês novo, com uma única leitura", () => {
    open("/?screen=dashboard&periodo=este-mes", "2026-11-01T02:58:00.000Z");
    expect(reads).toEqual([{ from: "2026-10-01", to: "2026-10-31" }]);

    passTime(2 * STORE_TODAY_TICK_MS);

    expect(reads).toEqual([
      { from: "2026-10-01", to: "2026-10-31" },
      { from: "2026-11-01", to: "2026-11-30" },
    ]);
    passTime(5 * STORE_TODAY_TICK_MS);
    expect(reads).toHaveLength(2);
  });

  it("Este mês na virada de um dia comum não lê de novo e o Atualizado passa a dizer a data", () => {
    open("/?screen=dashboard&periodo=este-mes", "2026-10-15T02:58:00.000Z");
    expect(updatedBesideTitle()).toBe("Atualizado às 23:58");

    passTime(2 * STORE_TODAY_TICK_MS);

    expect(updatedBesideTitle()).toBe("Atualizado em 14/10/2026 às 23:58");
    expect(updatedForReader()).toBe("Atualizado em 14/10/2026 às 23:58");
    expect(reads).toHaveLength(1);
  });

  it("um período escolhido à mão não muda na virada e não lê de novo", () => {
    open(
      "/?screen=dashboard&de=2026-10-05&ate=2026-10-20",
      "2026-10-31T02:58:00.000Z"
    );
    const custom = { from: "2026-10-05", to: "2026-10-20" };
    expect(reads).toEqual([custom]);

    passTime(2 * STORE_TODAY_TICK_MS);

    expect(reads).toEqual([custom]);
    expect(window.location.search).toContain("de=2026-10-05");
  });

  it("o relógio um dia adiantado em relação ao servidor deixa a página no dia do servidor, sem leituras repetidas", () => {
    open(
      "/?screen=dashboard&periodo=30-dias",
      "2026-10-15T15:00:00.000Z",
      -DAY_MS
    );
    const serverDay = { from: "2026-09-15", to: "2026-10-14" };
    const deviceDay = { from: "2026-09-16", to: "2026-10-15" };
    expect(reads).toEqual([deviceDay, serverDay]);

    passTime(30 * STORE_TODAY_TICK_MS);

    expect(reads).toEqual([deviceDay, serverDay]);
    expect(updatedBesideTitle()).toBe("Atualizado às 12:00");
  });

  it("o relógio adiantado de algumas horas que vira antes do servidor custa uma leitura extra e a página volta ao dia do servidor", () => {
    open(
      "/?screen=dashboard&periodo=30-dias",
      "2026-10-15T02:58:00.000Z",
      -3 * HOUR_MS
    );
    const serverDay = { from: "2026-09-15", to: "2026-10-14" };
    expect(reads).toEqual([serverDay]);

    passTime(2 * STORE_TODAY_TICK_MS);

    const deviceDay = { from: "2026-09-16", to: "2026-10-15" };
    expect(reads).toEqual([serverDay, deviceDay, serverDay]);
    passTime(30 * STORE_TODAY_TICK_MS);
    expect(reads).toHaveLength(3);
  });
});
