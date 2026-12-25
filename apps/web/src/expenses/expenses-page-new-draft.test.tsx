// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { expense: api } }));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/period-summary-stale", () => ({
  markPeriodSummaryStale: vi.fn(),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";
import { useFormDialog } from "./use-form-dialog";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const NOW = new Date("2026-11-15T02:30:00.000Z");
const FRETE = "f0000000-0000-4000-8000-000000000001";
const DESCRIPTION = "Entrega do motoboy";
const NEW_DRAFT = "Aluguel do galpão";
const EDIT_SUFFIX = " de sábado";

const frete: ExpenseCategoryReadModel = {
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

const saved: ExpenseReadModel = {
  amount: "35.50",
  categoryGroup: "operational",
  categoryId: FRETE,
  categoryName: "Frete",
  competenceOn: "2026-11-02",
  createdAt: "2026-11-02T12:00:00.000Z",
  description: DESCRIPTION,
  id: "e0000001-0000-4000-8000-000000000000",
  organizationId,
  payee: "Moto Já",
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: "2026-11-02T12:00:00.000Z",
  version: 3,
  voidedAt: null,
};

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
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
  return userEvent.setup();
}

const description = () => screen.getByLabelText<HTMLInputElement>("Descrição");
const press = (user: User, name: string) =>
  user.click(screen.getByRole("button", { name }));
const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function openNew(user: User) {
  await user.click(await screen.findByRole("button", { name: "Nova despesa" }));
  await screen.findByRole("dialog", { name: "Nova despesa" });
}

async function openEdit(user: User) {
  await user.click(
    await screen.findByRole("button", {
      name: `Editar despesa ${DESCRIPTION}`,
    })
  );
  await screen.findByRole("dialog", { name: "Editar despesa" });
}

async function repeatSaved(user: User) {
  await user.click(
    await screen.findByRole("button", {
      name: `Mais ações para ${DESCRIPTION}`,
    })
  );
  await user.click(
    await screen.findByRole("menuitem", {
      name: `Lançar de novo a despesa ${DESCRIPTION}`,
    })
  );
  await screen.findByRole("dialog", { name: "Nova despesa" });
}

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await closed();
}

async function leave(user: User, button: string) {
  await press(user, button);
  await closed();
}

async function typeInNewAndEscape(user: User) {
  await openNew(user);
  await user.type(description(), NEW_DRAFT);
  await pressEscape(user);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.create.mockResolvedValue({ expense: saved });
  api.update.mockResolvedValue({ expense: saved });
  api.list.mockResolvedValue({
    count: 1,
    expenses: [saved],
    nextCursor: null,
    total: "35.50",
  });
  api.listCategories.mockResolvedValue({ categories: [frete] });
  api.listRules.mockResolvedValue({ rules: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('o rascunho de "Nova despesa" e o "Editar" de outra', () => {
  it.each(["Fechar", "Cancelar", "Salvar alterações"])(
    'volta depois de abrir "Editar" e sair por "%s"',
    async (way) => {
      const user = renderPage();
      await typeInNewAndEscape(user);

      await openEdit(user);
      expect(description().value).toBe(DESCRIPTION);
      await leave(user, way);
      await openNew(user);

      expect(description().value).toBe(NEW_DRAFT);
    }
  );

  it('volta depois de digitar em "Editar", e a edição guarda o dela', async () => {
    const user = renderPage();
    await typeInNewAndEscape(user);

    await openEdit(user);
    await user.type(description(), EDIT_SUFFIX);
    await pressEscape(user);
    await openNew(user);
    expect(description().value).toBe(NEW_DRAFT);
    await pressEscape(user);
    await openEdit(user);

    expect(description().value).toBe(`${DESCRIPTION}${EDIT_SUFFIX}`);
  });

  it('"Cancelar" em "Nova despesa" descarta o dela e não o da edição', async () => {
    const user = renderPage();
    await openEdit(user);
    await user.type(description(), EDIT_SUFFIX);
    await pressEscape(user);
    await typeInNewAndEscape(user);

    await openNew(user);
    expect(description().value).toBe(NEW_DRAFT);
    await leave(user, "Cancelar");
    await openNew(user);
    expect(description().value).toBe("");
    await pressEscape(user);
    await openEdit(user);

    expect(description().value).toBe(`${DESCRIPTION}${EDIT_SUFFIX}`);
  });

  it("salvar a despesa nova descarta o dela e não o da edição", async () => {
    const user = renderPage();
    await openEdit(user);
    await user.type(description(), EDIT_SUFFIX);
    await pressEscape(user);

    await openNew(user);
    await user.type(screen.getByLabelText("Valor"), "10");
    await user.click(screen.getByRole("combobox", { name: "Categoria" }));
    await user.click(await screen.findByRole("option", { name: "Frete" }));
    await user.type(description(), NEW_DRAFT);
    await leave(user, "Registrar despesa");
    expect(api.create).toHaveBeenCalledTimes(1);
    await openNew(user);
    expect(description().value).toBe("");
    await pressEscape(user);
    await openEdit(user);

    expect(description().value).toBe(`${DESCRIPTION}${EDIT_SUFFIX}`);
  });
});

describe('o rascunho de "Editar" e o de "Lançar de novo"', () => {
  it.each(["Cancelar", "Registrar despesa"])(
    'o de "Editar" continua depois de "%s" no lançar de novo',
    async (way) => {
      const user = renderPage();
      await openEdit(user);
      await user.type(description(), EDIT_SUFFIX);
      await pressEscape(user);

      await repeatSaved(user);
      await leave(user, way);
      await openEdit(user);

      expect(description().value).toBe(`${DESCRIPTION}${EDIT_SUFFIX}`);
    }
  );

  it('o de "Lançar de novo" continua depois de abrir "Editar"', async () => {
    const user = renderPage();
    await repeatSaved(user);
    await user.type(description(), EDIT_SUFFIX);
    await pressEscape(user);

    await openEdit(user);
    await leave(user, "Cancelar");
    await repeatSaved(user);

    expect(description().value).toBe(`${DESCRIPTION}${EDIT_SUFFIX}`);
  });
});

describe('o rascunho de "Lançar de novo" é da versão da despesa de origem', () => {
  interface Source {
    id: string;
    version: number;
  }
  const noOrigin = () => () => null;
  const noop = () => undefined;
  const typed = { note: "da versão 1" };

  function openCopyWithDraft() {
    const { result } = renderHook(() =>
      useFormDialog<Source, typeof typed>({
        busy: false,
        onOpen: noop,
        originOf: noOrigin,
      })
    );
    const close = () => {
      act(() => result.current.dialog.onOpenChange(false));
      act(() => result.current.dialog.onOpenChangeComplete(false));
    };
    const openCopy = (version: number) =>
      act(() => result.current.openCopy({ id: "a", version }, null));
    openCopy(1);
    act(() => result.current.onDraftChange(typed));
    close();
    return { close, openCopy, result };
  }

  it("a mesma versão traz o rascunho de volta", () => {
    const { openCopy, result } = openCopyWithDraft();
    openCopy(1);
    expect(result.current.keptDraft).toBe(typed);
  });

  it("a origem mudou de versão: o rascunho da versão antiga não volta", () => {
    const { openCopy, result } = openCopyWithDraft();
    openCopy(2);
    expect(result.current.keptDraft).toBeUndefined();
  });
});
