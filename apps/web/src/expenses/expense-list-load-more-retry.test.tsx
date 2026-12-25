// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  listCategories: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { expense: api },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const NOW = new Date("2026-11-15T15:00:00.000Z");

function expense(index: number): ExpenseReadModel {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryId: "c1",
    categoryName: "Frete",
    competenceOn: "2026-11-10",
    createdAt: "2026-11-10T12:00:00.000Z",
    description: `Despesa ${index}`,
    id: `e${index}`,
    organizationId: "org_1",
    payee: null,
    recurringRuleId: null,
    saleId: null,
    status: "active",
    updatedAt: "2026-11-10T12:00:00.000Z",
    version: 1,
    voidedAt: null,
  };
}

/** Three pages of one row each; the cursor of a page is its number. */
function pageOf(cursor: string | null) {
  const index = cursor === null ? 1 : Number(cursor);
  return {
    count: 3,
    expenses: [expense(index)],
    nextCursor: index < 3 ? String(index + 1) : null,
    total: "30.00",
    totalsByCategory: [],
  };
}

/** The next read of the list stays open until the test ends it. */
function holdNextRead() {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const read = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  api.list.mockImplementationOnce(() => read);
  return { reject, resolve };
}

async function renderFirstPage() {
  render(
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
  );
  await screen.findByText("Despesa 1");
}

const loadMore = () => screen.getByRole("button", { name: "Carregar mais" });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  api.list.mockReset();
  api.list.mockImplementation(({ cursor }: { cursor: string | null }) =>
    Promise.resolve(pageOf(cursor))
  );
  api.listCategories.mockResolvedValue({ categories: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Carregar mais de Despesas", () => {
  it("depois de uma falha, a nova tentativa que dá certo leva o foco à linha nova", async () => {
    const user = userEvent.setup();
    await renderFirstPage();
    const failRead = holdNextRead();
    await user.click(loadMore());
    await screen.findByRole("button", { name: "Carregando…" });
    failRead.reject(new Error("offline"));
    await screen.findByText("Não foi possível carregar as despesas.");
    expect(document.activeElement).toBe(loadMore());

    const answerRead = holdNextRead();
    await user.keyboard("{Enter}");
    await screen.findByRole("button", { name: "Carregando…" });
    answerRead.resolve(pageOf("2"));

    await screen.findByText("Despesa 2");
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Editar despesa Despesa 2"
      )
    );
  });

  it("um segundo toque durante a leitura não lê a página seguinte", async () => {
    const user = userEvent.setup();
    await renderFirstPage();
    const second = holdNextRead();
    await user.click(loadMore());
    await user.click(
      await screen.findByRole("button", { name: "Carregando…" })
    );

    second.resolve(pageOf("2"));
    await screen.findByText("Despesa 2");
    await waitFor(() => expect(loadMore()).toBeTruthy());
    await new Promise<void>((done) => setImmediate(done));

    expect(api.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Despesa 3")).toBeNull();
  });
});
