// @vitest-environment happy-dom
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useEffect, useMemo } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardPage } from "./dashboard-page";
import type { Period } from "./result-period";

// opening a popup on a busy machine takes longer than the 1 s and 5 s defaults
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 20_000 });

/**
 * Which day rules the periods of the Resultado and the month of a new goal, what the notice over the device's copy
 * says of work not sent, and what a reload keeps of the period.
 */

const h = vi.hoisted(() => ({
  pending: 0,
  reads: [] as { from: string; to: string }[],
  sending: 0,
  serverNow: "",
  source: "server" as "cache" | "server",
}));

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
  useRuntimeSnapshot: () => ({
    counts: { pending: h.pending, sending: h.sending },
  }),
}));
vi.mock("./use-goals", () => ({
  useGoals: () => ({
    reload: () => undefined,
    state: { error: null, goals: [], isLoading: false },
  }),
}));
vi.mock("./use-period-summary", () => ({
  useComparisonReads: () => ({ comparison: null, salesComparison: null }),
  usePeriodSummary: (_organization: string, period: Period) => {
    const { from, to } = period;
    useEffect(() => {
      h.reads.push({ from, to });
    }, [from, to]);
    const summary = useMemo(
      () => ({
        generatedAt: h.serverNow,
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
        source: h.source,
        summary,
      },
    };
  },
}));

const PERIOD_BUTTON = /^Período: /;
const THIRTY_DAYS = /30 dias/;
const METAS_TAB = /Metas/;

function open(address: string, deviceNow: string, state: unknown = null) {
  vi.setSystemTime(new Date(deviceNow));
  window.history.replaceState(state, "", address);
  return render(<DashboardPage />);
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-11-03T15:00:00.000Z"),
    toFake: ["Date"],
  });
  h.pending = 0;
  h.sending = 0;
  h.reads.length = 0;
  h.serverNow = "2026-11-03T15:00:00.000Z";
  h.source = "server";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Resultado: o dia que rege o período", () => {
  it("a data da cópia do aparelho não volta o 'Mês passado' para o mês anterior ao da cópia", () => {
    h.source = "cache";
    h.serverNow = "2026-10-25T15:00:00.000Z";
    open("/?screen=dashboard&periodo=mes-passado", "2026-11-03T15:00:00.000Z");
    expect(h.reads).toEqual([{ from: "2026-10-01", to: "2026-10-31" }]);
  });

  it("a meta nova começa no mês do dia do servidor, não no do relógio adiantado do aparelho", () => {
    h.serverNow = "2026-10-31T23:00:00.000Z";
    open("/?screen=dashboard&periodo=este-mes", "2026-11-01T15:00:00.000Z");
    fireEvent.click(screen.getByRole("tab", { name: METAS_TAB }));
    fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));
    expect(
      within(screen.getByRole("dialog")).getByText(
        "Começa em outubro de 2026 e mede os mesmos números do Resultado."
      )
    ).toBeTruthy();
  });
});

describe("Resultado: o aviso sobre a cópia do aparelho", () => {
  it("conta as alterações guardadas e as que estão sendo enviadas, que não estão nos números", () => {
    h.source = "cache";
    h.pending = 2;
    h.sending = 1;
    open("/?screen=dashboard&periodo=este-mes", "2026-11-03T15:00:00.000Z");
    expect(
      screen.getByText(
        "Há 3 alterações guardadas neste aparelho que ainda não entram no resultado."
      )
    ).toBeTruthy();
  });
});

describe("Resultado: o período que veio do Histórico", () => {
  it("não volta a valer na recarga depois que a pessoa escolhe outro", async () => {
    const fromHistory = {
      resultPeriod: { from: "2026-09-01", to: "2026-09-30" },
    };
    const first = open(
      "/?screen=dashboard",
      "2026-11-03T15:00:00.000Z",
      fromHistory
    );
    expect(h.reads).toEqual([{ from: "2026-09-01", to: "2026-09-30" }]);
    fireEvent.click(screen.getByRole("button", { name: PERIOD_BUTTON }));
    fireEvent.click(await screen.findByRole("button", { name: THIRTY_DAYS }));
    const chosen = { from: "2026-10-05", to: "2026-11-03" };
    expect(h.reads.at(-1)).toEqual(chosen);
    first.unmount();

    h.reads.length = 0;
    render(<DashboardPage />);

    expect(h.reads).toEqual([chosen]);
  });
});
