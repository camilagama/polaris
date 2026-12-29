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
const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/orpc", () => ({ orpcClient: { expense: api } }));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

// 23:30 of 30 November in São Paulo, already December in UTC
const NOW = new Date("2026-12-01T02:30:00.000Z");
const CURRENT = { from: "2026-11-01", to: "2026-11-30" };

async function open(at: string, role = "owner") {
  window.history.replaceState({ kept: true }, "", at);
  const steps = window.history.length;
  render(
    <StrictMode>
      <StaticOrganizationProvider
        organization={{
          id: "org_1",
          name: "Loja do teste",
          role,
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

const address = () =>
  `${window.location.pathname}${window.location.search}${window.location.hash}`;
const monthsRead = () =>
  api.list.mock.calls.map(([{ from, to }]) => ({ from, to }));
const dialog = () => screen.queryByRole("dialog", { name: "Nova despesa" });
const titleButton = () =>
  document.querySelector<HTMLButtonElement>("[data-expense-new]");
// by CSS: the open dialog takes the page under it out of the accessibility tree
const openedTab = () =>
  document.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
const field = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(label).value;
const todayInForm = () =>
  screen.queryByRole("button", { name: "Data de competência, 30/11/2026" });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  connection.online = true;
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

describe("Despesas opened with `?nova=1`", () => {
  it("opens the blank form with today's date and takes `nova` out with no step in the history", async () => {
    const steps = await open("/expenses?nova=1");
    await waitFor(() => expect(dialog()).toBeTruthy());
    expect(field("Valor")).toBe("");
    expect(field("Descrição")).toBe("");
    expect(todayInForm()).toBeTruthy();
    expect(openedTab()).toBe("Lançamentos");
    expect(address()).toBe("/expenses");
    expect(window.history.length).toBe(steps);
    expect(window.history.state).toEqual({ kept: true });
  });

  it.each(["Cancelar", "Fechar"])(
    'gives the focus to the "Nova despesa" of the title when closed by "%s"',
    async (control) => {
      await open("/expenses?nova=1");
      const user = userEvent.setup();
      await waitFor(() => expect(dialog()).toBeTruthy());
      await user.click(screen.getByRole("button", { name: control }));
      await waitFor(() => expect(dialog()).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(titleButton()));
    }
  );

  it("does not open again after the reload of the address it left", async () => {
    await open("/expenses?nova=1");
    await waitFor(() => expect(dialog()).toBeTruthy());
    cleanup();
    await open(address());
    expect(dialog()).toBeNull();
  });

  it("keeps the month `mes` asks for, with today's date in the form", async () => {
    await open("/expenses?mes=2026-10&nova=1");
    await waitFor(() => expect(dialog()).toBeTruthy());
    expect(todayInForm()).toBeTruthy();
    expect(address()).toBe("/expenses");
    expect(monthsRead()).toContainEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(monthsRead()).not.toContainEqual(CURRENT);
  });

  it.each(["recorrentes", "categorias", "xyz"])(
    "goes to Lançamentos from `ver=%s`, as the button of the title does",
    async (view) => {
      await open(`/expenses?ver=${view}&nova=1#fim`);
      await waitFor(() => expect(dialog()).toBeTruthy());
      expect(openedTab()).toBe("Lançamentos");
      expect(address()).toBe("/expenses#fim");
    }
  );

  it("does offline what the button of the title does offline", async () => {
    connection.online = false;
    await open("/expenses");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Nova despesa" }));
    await waitFor(() => expect(dialog()).toBeTruthy());
    const byButton = dialog()?.textContent;
    cleanup();

    await open("/expenses?nova=1");
    await waitFor(() => expect(dialog()).toBeTruthy());
    expect(dialog()?.textContent).toBe(byButton);
    expect(address()).toBe("/expenses");
  });
});

describe("Despesas opened without a new expense asked for", () => {
  it.each(["", "?nova=", "?nova=0", "?nova=true", "?nova=11"])(
    "opens as ever on /expenses%s",
    async (search) => {
      await open(`/expenses${search}`);
      expect(dialog()).toBeNull();
      expect(openedTab()).toBe("Lançamentos");
      expect(monthsRead()).toContainEqual(CURRENT);
      expect(address()).toBe("/expenses");
    }
  );

  it("leaves `ver` as it is beside another value of `nova`", async () => {
    await open("/expenses?ver=recorrentes&nova=2");
    expect(dialog()).toBeNull();
    expect(openedTab()).toBe("Recorrentes");
    expect(address()).toBe("/expenses?ver=recorrentes");
  });

  it("opens no form for who cannot register an expense", async () => {
    await open("/expenses?ver=categorias&nova=1", "unknown");
    expect(dialog()).toBeNull();
    expect(openedTab()).toBe("Categorias");
    expect(address()).toBe("/expenses?ver=categorias");
  });
});
