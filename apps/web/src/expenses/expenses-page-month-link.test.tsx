// @vitest-environment happy-dom
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { expense: api } }));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

// 23:30 of 30 November in São Paulo, already December in UTC
const NOW = new Date("2026-12-01T02:30:00.000Z");
const CURRENT = { from: "2026-11-01", to: "2026-11-30" };

async function open(at: string) {
  window.history.replaceState({ kept: true }, "", at);
  const steps = window.history.length;
  render(
    <StrictMode>
      <StaticOrganizationProvider
        organization={{
          id: "org_1",
          name: "Loja do teste",
          role: "owner",
          timezone: "America/Sao_Paulo",
        }}
      >
        <ExpensesPage />
      </StaticOrganizationProvider>
    </StrictMode>
  );
  await waitFor(() => expect(api.list).toHaveBeenCalled());
  return steps;
}

const monthsRead = () => [
  ...new Set(api.list.mock.calls.map(([input]) => JSON.stringify(input))),
];
const asked = () =>
  monthsRead().map((input) => {
    const { from, to } = JSON.parse(input);
    return { from, to };
  });
const address = () =>
  `${window.location.pathname}${window.location.search}${window.location.hash}`;
const picker = () =>
  document.querySelector<HTMLElement>("#expense-month")?.textContent;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  api.list.mockReset().mockResolvedValue({
    expenses: [],
    nextCursor: null,
    total: "0.00",
    totalsByCategory: [],
  });
  api.listCategories.mockReset().mockResolvedValue({ categories: [] });
  api.listRules.mockReset().mockResolvedValue({ rules: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Despesas opened with a month in the address", () => {
  it("opens on it, reads only it, and takes `mes` out with no step in the history", async () => {
    const steps = await open("/expenses?mes=2026-10");
    expect(asked()).toEqual([{ from: "2026-10-01", to: "2026-10-31" }]);
    expect(picker()).toContain("Outubro de 2026");
    expect(address()).toBe("/expenses");
    expect(window.history.length).toBe(steps);
    expect(window.history.state).toEqual({ kept: true });
  });

  it("keeps `ver` and what else the address has", async () => {
    await open("/expenses?ver=recorrentes&mes=2026-10#fim");
    expect(address()).toBe("/expenses?ver=recorrentes#fim");
    expect(asked()).toEqual([{ from: "2026-10-01", to: "2026-10-31" }]);
  });

  it("takes `mes` out beside a `ver` that is no part", async () => {
    await open("/expenses?mes=2026-10&ver=xyz");
    expect(address()).toBe("/expenses");
  });

  it("takes the first month of the calendar of the expenses", async () => {
    await open("/expenses?mes=2000-01");
    expect(asked()).toEqual([{ from: "2000-01-01", to: "2000-01-31" }]);
  });

  it.each(["abc", "2026-13", "1999-12", "", "2026-10-05"])(
    "ignores mes=%s: the current month, no error, and `mes` leaves the address",
    async (month) => {
      await open(`/expenses?mes=${month}`);
      expect(asked()).toEqual([CURRENT]);
      expect(picker()).toContain("Novembro de 2026");
      expect(document.querySelector('[role="alert"]')).toBeNull();
      expect(address()).toBe("/expenses");
    }
  );

  it("keeps the draft of a new expense as always: the month asked for stays and the date is still today", async () => {
    await open("/expenses?mes=2026-10");
    const user = userEvent.setup();
    const openNew = async () => {
      await user.click(screen.getByRole("button", { name: "Nova despesa" }));
      await screen.findByRole("dialog", { name: "Nova despesa" });
    };
    await openNew();
    await user.type(screen.getByLabelText("Descrição"), "Aluguel");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openNew();
    expect(screen.getByLabelText<HTMLInputElement>("Descrição").value).toBe(
      "Aluguel"
    );
    expect(
      screen.getByRole("button", {
        name: "Data de competência, 30/11/2026",
      })
    ).toBeTruthy();
    expect(picker()).toContain("Outubro de 2026");
  });

  it("opens on the current month again after the address lost `mes`", async () => {
    await open("/expenses?mes=2026-10");
    cleanup();
    api.list.mockClear();
    await open(address());
    expect(asked()).toEqual([CURRENT]);
  });
});
