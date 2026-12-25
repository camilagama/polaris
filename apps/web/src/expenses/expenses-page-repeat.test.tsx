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
  create: vi.fn(),
  list: vi.fn(),
  listCategories: vi.fn(),
  listRules: vi.fn(),
  markStale: vi.fn(),
  update: vi.fn(),
  void: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      create: api.create,
      list: api.list,
      listCategories: api.listCategories,
      listRules: api.listRules,
      update: api.update,
      void: api.void,
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/period-summary-stale", () => ({
  markPeriodSummaryStale: api.markStale,
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ExpensesPage } from "./expenses-page";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
// already the 15th in UTC, still the 14th in the store: "today" is the store's day
const NOW = new Date("2026-11-15T02:30:00.000Z");
const STORE_TODAY = "2026-11-14";
const FRETE = "f0000000-0000-4000-8000-000000000001";
const EMBALAGEM = "f0000000-0000-4000-8000-000000000002";
const DESCRIPTION = "Entrega do motoboy";
const TRIGGER_NAME = `Mais ações para ${DESCRIPTION}`;
const TODAY_BUTTON = /^Data de competência, 14\/11\/2026/;
const NEW_DRAFT = "Rascunho do botão";
const PAYEE_LABEL = /^Favorecido/;

function category(
  id: string,
  name: string,
  status: ExpenseCategoryReadModel["status"] = "active"
): ExpenseCategoryReadModel {
  return {
    archivedAt: status === "active" ? null : "2026-10-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id,
    name,
    organizationId,
    status,
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

const source: ExpenseReadModel = {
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
  saleId: "a0000000-0000-4000-8000-000000000001",
  status: "active",
  updatedAt: "2026-11-02T12:00:00.000Z",
  version: 3,
  voidedAt: null,
};

/** What the server gets: the fields of the form and the organization, nothing else of the source. */
const sentCopy = {
  amount: "35.50",
  categoryId: FRETE,
  competenceOn: STORE_TODAY,
  description: DESCRIPTION,
  organizationId,
  payee: "Moto Já",
};

const listAnswer = {
  count: 1,
  expenses: [source],
  nextCursor: null,
  total: "35.50",
};

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  return render(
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
}

async function repeat(user: User, description = DESCRIPTION) {
  await user.click(
    await screen.findByRole("button", {
      name: `Mais ações para ${description}`,
    })
  );
  await user.click(
    await screen.findByRole("menuitem", {
      name: `Lançar de novo a despesa ${description}`,
    })
  );
  await screen.findByRole("dialog", { name: "Nova despesa" });
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const categoryField = () => screen.getByRole("combobox", { name: "Categoria" });
const press = (user: User, name: string) =>
  user.click(screen.getByRole("button", { name }));
const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function leaveDraftOfNew(user: User) {
  await user.click(await screen.findByRole("button", { name: "Nova despesa" }));
  await user.type(await screen.findByLabelText("Descrição"), NEW_DRAFT);
  await user.keyboard("{Escape}");
  await closed();
}

async function draftOfNew(user: User): Promise<string> {
  await press(user, "Nova despesa");
  await screen.findByRole("dialog", { name: "Nova despesa" });
  return field("Descrição").value;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/expenses");
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.create.mockResolvedValue({ expense: source });
  api.list.mockResolvedValue(listAnswer);
  api.listCategories.mockResolvedValue({
    categories: [category(FRETE, "Frete"), category(EMBALAGEM, "Embalagem")],
  });
  api.listRules.mockResolvedValue({ rules: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('"Lançar de novo" numa despesa', () => {
  it('abre "Nova despesa" preenchida com a linha e com a data de hoje da loja, sem gravar nada', async () => {
    const user = userEvent.setup();
    renderPage();
    await repeat(user);
    expect(field("Valor").value).toBe("35,50");
    expect(categoryField().textContent).toContain("Frete");
    expect(screen.getByLabelText<HTMLInputElement>(PAYEE_LABEL).value).toBe(
      "Moto Já"
    );
    expect(field("Descrição").value).toBe(DESCRIPTION);
    screen.getByRole("button", { name: TODAY_BUTTON });
    screen.getByRole("button", { name: "Registrar despesa" });
    expect(api.create).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
  });

  it.each(["{Escape}", "Cancelar"])(
    "fechar por %s não grava nada e devolve o foco ao menu da linha",
    async (way) => {
      const user = userEvent.setup();
      renderPage();
      await repeat(user);
      if (way === "Cancelar") {
        await press(user, way);
      } else {
        await user.keyboard(way);
      }
      await closed();
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("button", { name: TRIGGER_NAME })
        )
      );
      expect(api.create).not.toHaveBeenCalled();
      expect(api.update).not.toHaveBeenCalled();
    }
  );

  it('só "Registrar despesa" grava: uma despesa nova, sem identificador nem venda da origem', async () => {
    const user = userEvent.setup();
    renderPage();
    await repeat(user);
    await press(user, "Registrar despesa");
    await screen.findByText("Despesa registrada.");
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.create.mock.calls[0]?.[0]).toStrictEqual(sentCopy);
    expect(api.update).not.toHaveBeenCalled();
    expect(api.void).not.toHaveBeenCalled();
  });

  it("categoria arquivada vem vazia e é pedida como hoje", async () => {
    api.listCategories.mockResolvedValue({
      categories: [
        category(FRETE, "Frete", "archived"),
        category(EMBALAGEM, "Embalagem"),
      ],
    });
    const user = userEvent.setup();
    renderPage();
    await repeat(user);
    expect(categoryField().textContent).toBe("Escolha uma categoria");
    await press(user, "Registrar despesa");
    await screen.findByText("Escolha uma categoria.");
    expect(api.create).not.toHaveBeenCalled();

    await user.click(categoryField());
    await user.click(await screen.findByRole("option", { name: "Embalagem" }));
    await press(user, "Registrar despesa");
    await screen.findByText("Despesa registrada.");
    expect(api.create.mock.calls[0]?.[0]).toStrictEqual({
      ...sentCopy,
      categoryId: EMBALAGEM,
    });
  });

  it.each([
    ["active", "Frete"],
    ["archived", "Escolha uma categoria"],
  ] as const)(
    "com as categorias ainda em leitura, o campo se resolve quando chegam (%s)",
    async (status, shown) => {
      let answer: (value: { categories: ExpenseCategoryReadModel[] }) => void =
        () => undefined;
      api.listCategories.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      const user = userEvent.setup();
      renderPage();
      await repeat(user);
      expect(categoryField().textContent).toBe("Escolha uma categoria");
      answer({
        categories: [
          category(FRETE, "Frete", status),
          category(EMBALAGEM, "Embalagem"),
        ],
      });
      // the other category among the options says the read reached the form: only then the field means something
      await user.click(categoryField());
      await screen.findByRole("option", { name: "Embalagem" });
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
      expect(categoryField().textContent).toBe(shown);
    }
  );

  it.each(["Cancelar", "Registrar despesa"])(
    'o rascunho de "Nova despesa" continua depois de "%s" no lançar de novo',
    async (button) => {
      const user = userEvent.setup();
      renderPage();
      await leaveDraftOfNew(user);
      await repeat(user);
      expect(field("Descrição").value).toBe(DESCRIPTION);
      await press(user, button);
      await closed();
      expect(await draftOfNew(user)).toBe(NEW_DRAFT);
    }
  );

  it("o que foi mudado no lançar de novo volta na mesma linha e não toca o rascunho do botão", async () => {
    const user = userEvent.setup();
    renderPage();
    await leaveDraftOfNew(user);
    await repeat(user);
    await user.clear(field("Valor"));
    await user.type(field("Valor"), "40,00");
    await user.keyboard("{Escape}");
    await closed();

    await repeat(user);
    expect(field("Valor").value).toBe("40,00");
    await press(user, "Cancelar");
    await closed();

    await repeat(user);
    expect(field("Valor").value).toBe("35,50");
    await press(user, "Cancelar");
    await closed();
    expect(await draftOfNew(user)).toBe(NEW_DRAFT);
  });

  it("o que foi mudado numa linha não passa para outra, e abrir em outra o descarta", async () => {
    // same version as the first row: only the id tells the two drafts apart
    const other: ExpenseReadModel = {
      ...source,
      amount: "12.00",
      categoryId: EMBALAGEM,
      categoryName: "Embalagem",
      description: "Caixas de papelão",
      id: "e0000002-0000-4000-8000-000000000000",
      payee: "Papelaria Sul",
    };
    api.list.mockResolvedValue({
      ...listAnswer,
      count: 2,
      expenses: [source, other],
      total: "47.50",
    });
    const user = userEvent.setup();
    renderPage();
    await repeat(user);
    await user.clear(field("Valor"));
    await user.type(field("Valor"), "40,00");
    await user.keyboard("{Escape}");
    await closed();

    await repeat(user, other.description);
    expect(field("Valor").value).toBe("12,00");
    expect(categoryField().textContent).toContain("Embalagem");
    expect(screen.getByLabelText<HTMLInputElement>(PAYEE_LABEL).value).toBe(
      "Papelaria Sul"
    );
    expect(field("Descrição").value).toBe(other.description);
    await user.keyboard("{Escape}");
    await closed();

    await repeat(user);
    expect(field("Valor").value).toBe("35,50");
  });

  it('o "Nova despesa" sem rascunho continua em branco depois de um lançar de novo', async () => {
    const user = userEvent.setup();
    renderPage();
    await repeat(user);
    await user.keyboard("{Escape}");
    await closed();
    expect(await draftOfNew(user)).toBe("");
    expect(field("Valor").value).toBe("");
  });
});
