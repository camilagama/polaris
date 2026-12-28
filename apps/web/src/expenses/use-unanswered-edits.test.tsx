// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
} from "@polaris/contracts";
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
  listRules: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { expense: api },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ACCESS_DENIED_TEXT, CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const FRETE = "f0000000-0000-4000-8000-000000000001";
const NOTHING_CHANGED = "Nada mudou.";
const UPDATED = "Despesa atualizada.";

const category: ExpenseCategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  groupKey: "operational",
  id: FRETE,
  name: "Frete",
  organizationId,
  status: "active",
  systemKey: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

const first: ExpenseReadModel = {
  amount: "10.00",
  categoryGroup: "operational",
  categoryId: FRETE,
  categoryName: "Frete",
  competenceOn: "2026-11-10",
  createdAt: "2026-11-10T12:00:00.000Z",
  description: "Despesa 1",
  id: "e0000001-0000-4000-8000-000000000000",
  organizationId,
  payee: null,
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: "2026-11-10T12:00:00.000Z",
  version: 1,
  voidedAt: null,
};

const second: ExpenseReadModel = {
  ...first,
  description: "Despesa 2",
  id: "e0000002-0000-4000-8000-000000000000",
};

type User = ReturnType<typeof userEvent.setup>;

async function renderPage() {
  const user = userEvent.setup();
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <ExpensesPage />
    </StaticOrganizationProvider>
  );
  await screen.findByText(first.description);
  return user;
}

async function openEdit(user: User, expense: ExpenseReadModel) {
  await user.click(
    await screen.findByRole("button", {
      name: `Editar despesa ${expense.description}`,
    })
  );
  await screen.findByRole("dialog");
}

async function save(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Salvar alterações" })
  );
}

/** The save of the first expense gets no answer, and its form stays open with the doubt. */
async function saveFirstAndLoseTheAnswer(user: User) {
  api.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await openEdit(user, first);
  await user.type(await screen.findByLabelText("Descrição"), " b");
  await save(user);
  await screen.findByText(CHANGE_FAULT_UNKNOWN);
}

const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function saysOnly(said: string, never: string) {
  await dialogGone();
  await screen.findByText(said);
  expect(screen.queryByText(never)).toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  window.localStorage.clear();
  window.sessionStorage.clear();
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({
    count: 2,
    expenses: [first, second],
    nextCursor: null,
    total: "20.00",
    totalsByCategory: [
      {
        categoryArchived: false,
        categoryId: FRETE,
        categoryName: "Frete",
        count: 2,
        total: "20.00",
      },
    ],
  });
  api.listCategories.mockResolvedValue({ categories: [category] });
  api.listRules.mockResolvedValue({ rules: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("aviso de uma despesa editada depois de um envio sem resposta", () => {
  it("o envio sem resposta de uma despesa não vale para outra: diz Nada mudou.", async () => {
    api.update.mockResolvedValue({ changed: false, expense: second });
    const user = await renderPage();
    await saveFirstAndLoseTheAnswer(user);
    await user.keyboard("{Escape}");
    await dialogGone();

    await openEdit(user, second);
    await save(user);

    await saysOnly(NOTHING_CHANGED, UPDATED);
  });

  it("uma recusa no reenvio não apaga a dúvida do primeiro envio: mantém Despesa atualizada.", async () => {
    api.update.mockResolvedValue({ changed: false, expense: first });
    const user = await renderPage();
    await saveFirstAndLoseTheAnswer(user);
    api.update.mockRejectedValueOnce(
      Object.assign(new Error("denied"), { code: "FORBIDDEN", status: 403 })
    );
    await save(user);
    await screen.findByText(ACCESS_DENIED_TEXT);

    await save(user);

    await saysOnly(UPDATED, NOTHING_CHANGED);
  });
});
