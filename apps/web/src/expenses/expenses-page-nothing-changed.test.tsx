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
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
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

const row: ExpenseReadModel = {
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
  await screen.findByText("Despesa 1");
  return user;
}

async function openEdit(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Editar despesa Despesa 1" })
  );
  await screen.findByRole("dialog");
}

async function save(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Salvar alterações" })
  );
}

async function typeInDescription(user: User) {
  await user.type(await screen.findByLabelText("Descrição"), " b");
}

/** The first save gets no answer, and the form stays open with the doubt. */
async function saveAndLoseTheAnswer(user: User) {
  api.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await openEdit(user);
  await typeInDescription(user);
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
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({
    count: 1,
    expenses: [row],
    nextCursor: null,
    total: "10.00",
    totalsByCategory: [
      {
        categoryArchived: false,
        categoryId: FRETE,
        categoryName: "Frete",
        count: 1,
        total: "10.00",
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

describe("aviso de uma despesa editada", () => {
  it("sem nada a mudar: diz Nada mudou. e relê a lista", async () => {
    api.update.mockResolvedValue({ changed: false, expense: row });
    const user = await renderPage();
    await openEdit(user);

    await save(user);

    await saysOnly(NOTHING_CHANGED, UPDATED);
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("com mudança: diz Despesa atualizada.", async () => {
    api.update.mockResolvedValue({ changed: true, expense: row });
    const user = await renderPage();
    await openEdit(user);

    await save(user);

    await saysOnly(UPDATED, NOTHING_CHANGED);
  });

  it("reenvio depois de envio sem resposta: mantém Despesa atualizada.", async () => {
    api.update.mockResolvedValue({ changed: false, expense: row });
    const user = await renderPage();
    await saveAndLoseTheAnswer(user);

    await save(user);

    await saysOnly(UPDATED, NOTHING_CHANGED);
  });

  it("reenvio do digitado que ficou depois de fechar por Esc: mantém a frase", async () => {
    api.update.mockResolvedValue({ changed: false, expense: row });
    const user = await renderPage();
    await saveAndLoseTheAnswer(user);
    await user.keyboard("{Escape}");
    await dialogGone();

    await openEdit(user);
    await save(user);

    await saysOnly(UPDATED, NOTHING_CHANGED);
  });

  it("depois de Cancelar, abrir de novo é outra edição: diz Nada mudou.", async () => {
    api.update.mockResolvedValue({ changed: false, expense: row });
    const user = await renderPage();
    await saveAndLoseTheAnswer(user);
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await dialogGone();

    await openEdit(user);
    await save(user);

    await saysOnly(NOTHING_CHANGED, UPDATED);
  });
});
