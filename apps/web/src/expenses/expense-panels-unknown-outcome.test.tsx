// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, useCallback } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import type { ExpenseCategoryForm } from "./expense-category-form";
import { expenseErrorMessage } from "./expense-errors";
import type { ExpenseRuleForm } from "./expense-rule-form";

const api = vi.hoisted(() => ({
  archiveCategory: vi.fn(),
  archiveRule: vi.fn(),
  createCategory: vi.fn(),
  createRule: vi.fn(),
  listRules: vi.fn(),
  renameCategory: vi.fn(),
  restoreCategory: vi.fn(),
}));
const connection = { online: true };

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      archiveCategory: api.archiveCategory,
      archiveRule: api.archiveRule,
      createCategory: api.createCategory,
      createRule: api.createRule,
      listRules: api.listRules,
      renameCategory: api.renameCategory,
      restoreCategory: api.restoreCategory,
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

const SAVED_RULE = {
  amount: "10,00",
  categoryId: "c1",
  description: "Aluguel",
  endsOn: null,
  frequency: "monthly" as const,
  payee: null,
  startsOn: "2026-12-01",
};

function FakeForm({
  feedback,
  onCancel,
  onSubmit,
}: {
  feedback: { text: string } | null;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <div data-testid="form">
      <input aria-label="Rascunho" />
      <p>{feedback?.text}</p>
      <button onClick={onSubmit} type="button">
        salvar
      </button>
      <button onClick={onCancel} type="button">
        cancelar
      </button>
    </div>
  );
}

vi.mock("./expense-rule-form", () => ({
  ExpenseRuleForm: ({
    feedback,
    onCancel,
    onSave,
  }: ComponentProps<typeof ExpenseRuleForm>) => {
    const submit = useCallback(() => {
      onSave(SAVED_RULE);
    }, [onSave]);
    return (
      <FakeForm feedback={feedback} onCancel={onCancel} onSubmit={submit} />
    );
  },
}));

vi.mock("./expense-category-form", () => ({
  ExpenseCategoryForm: ({
    feedback,
    onCancel,
    onSave,
  }: ComponentProps<typeof ExpenseCategoryForm>) => {
    const submit = useCallback(() => {
      onSave({ group: "operational", name: "Frete" });
    }, [onSave]);
    return (
      <FakeForm feedback={feedback} onCancel={onCancel} onSubmit={submit} />
    );
  },
}));

import { ExpenseCategoriesPanel } from "./expense-categories-panel";
import { ExpenseRulesPanel } from "./expense-rules-panel";

const organizationId = "org_1";
const FRETE = "f0000000-0000-4000-8000-000000000001";
const onChanged = vi.fn();
const onReload = vi.fn();
const onUpsert = vi.fn();

const noAnswer = () => new TypeError("Failed to fetch");
const serverFault = () =>
  Object.assign(new Error("status 500"), {
    code: "INTERNAL_SERVER_ERROR",
    status: 500,
  });
const badRequest = () =>
  Object.assign(new Error("bad"), { code: "BAD_REQUEST", status: 400 });

const DOUBTS: ReadonlyArray<readonly [string, () => unknown]> = [
  ["no connection", noAnswer],
  ["a 500", serverFault],
];

function ruleOf(rest: Partial<ExpenseRuleReadModel> = {}) {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryName: "Aluguel e contas",
    description: "Aluguel",
    endsOn: null,
    frequency: "monthly",
    id: "rule-a",
    nextOccurrenceOn: "2026-12-05",
    payee: null,
    startsOn: "2026-01-05",
    status: "active",
    version: 3,
    ...rest,
  } as unknown as ExpenseRuleReadModel;
}

function categoryOf(
  rest: Partial<ExpenseCategoryReadModel> = {}
): ExpenseCategoryReadModel {
  return {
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
    ...rest,
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function renderRules() {
  api.listRules.mockResolvedValue({ rules: [ruleOf()] });
  render(
    <ExpenseRulesPanel
      categories={[]}
      enabled
      onChanged={onChanged}
      organizationId={organizationId}
      today="2026-12-01"
    />
  );
  await screen.findByRole("button", {
    name: "Editar despesa recorrente Aluguel",
  });
  api.listRules.mockClear();
}

function renderCategories(category = categoryOf()) {
  render(
    <ExpenseCategoriesPanel
      onReload={onReload}
      onUpsert={onUpsert}
      organizationId={organizationId}
      state={{ categories: [category], error: null, isLoading: false }}
    />
  );
}

const draftInput = () => screen.getByLabelText<HTMLInputElement>("Rascunho");

async function typeAndSave(
  user: ReturnType<typeof userEvent.setup>,
  openName: string
) {
  await user.click(screen.getByRole("button", { name: openName }));
  await user.type(await screen.findByLabelText("Rascunho"), "digitado");
  await user.click(screen.getByRole("button", { name: "salvar" }));
}

const SUCCESS_TEXTS = ["Recorrente criada.", "Categoria “Frete” adicionada."];

function expectNoSuccessNotice() {
  for (const text of SUCCESS_TEXTS) {
    expect(screen.queryByText(text)).toBeNull();
  }
}

beforeEach(() => {
  connection.online = true;
  vi.spyOn(browserConnection, "isOnline").mockImplementation(
    () => connection.online
  );
  onChanged.mockResolvedValue(undefined);
  onReload.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const mock of [...Object.values(api), onChanged, onReload, onUpsert]) {
    mock.mockReset();
  }
});

describe("recurring expenses: a write that may have been saved", () => {
  it.each(DOUBTS)(
    "creating with %s reads the list once, keeps the form open with what was typed and sends nothing again",
    async (_label, fault) => {
      await renderRules();
      const failure = fault();
      api.createRule.mockRejectedValueOnce(failure);
      const read = deferred<{ rules: ExpenseRuleReadModel[] }>();
      api.listRules.mockReturnValueOnce(read.promise);
      const user = userEvent.setup();

      await typeAndSave(user, "Nova despesa recorrente");

      await waitFor(() => {
        expect(api.listRules).toHaveBeenCalledTimes(1);
      });
      expect(
        within(screen.getByTestId("form")).queryByText(
          expenseErrorMessage(failure, "rule-save")
        )
      ).toBeNull();
      read.resolve({ rules: [ruleOf(), ruleOf({ id: "rule-new" })] });

      const form = await screen.findByTestId("form");
      await waitFor(() => {
        expect(form.textContent).toContain(CHANGE_FAULT_UNKNOWN);
      });
      expect(form.textContent).toContain(
        expenseErrorMessage(failure, "rule-save")
      );
      expect(draftInput().value).toBe("digitado");
      expect(onChanged).toHaveBeenCalledTimes(1);
      expect(api.listRules).toHaveBeenCalledTimes(1);
      expect(api.createRule).toHaveBeenCalledTimes(1);
      expectNoSuccessNotice();
    }
  );

  it("a 400 reads nothing", async () => {
    await renderRules();
    const failure = badRequest();
    api.createRule.mockRejectedValueOnce(failure);
    const user = userEvent.setup();

    await typeAndSave(user, "Nova despesa recorrente");

    await waitFor(() => {
      expect(screen.getByTestId("form").textContent).toContain(
        expenseErrorMessage(failure, "rule-save")
      );
    });
    expect(onChanged).not.toHaveBeenCalled();
    expect(api.listRules).not.toHaveBeenCalled();
    expect(draftInput().value).toBe("digitado");
  });

  it("a read that fails keeps the rows and the notice of the write", async () => {
    await renderRules();
    const failure = noAnswer();
    api.createRule.mockRejectedValueOnce(failure);
    api.listRules.mockRejectedValueOnce(noAnswer());
    const user = userEvent.setup();

    await typeAndSave(user, "Nova despesa recorrente");

    await waitFor(() => {
      expect(screen.getByTestId("form").textContent).toContain(
        expenseErrorMessage(failure, "rule-save")
      );
    });
    expect(api.listRules).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Aluguel")).toBeTruthy();
    expect(draftInput().value).toBe("digitado");
    expectNoSuccessNotice();
  });

  it.each(DOUBTS)(
    "pausing with %s reads the list once and the notice says it may have been saved",
    async (_label, fault) => {
      await renderRules();
      const failure = fault();
      api.archiveRule.mockRejectedValueOnce(failure);
      api.listRules.mockResolvedValueOnce({
        rules: [ruleOf({ status: "archived", version: 4 })],
      });
      const user = userEvent.setup();

      await user.click(
        screen.getByRole("button", { name: "Mais ações para Aluguel" })
      );
      await user.click(
        await screen.findByRole("menuitem", {
          hidden: true,
          name: "Pausar despesa recorrente Aluguel",
        })
      );

      await screen.findByText(expenseErrorMessage(failure, "rule-archive"));
      expect(api.listRules).toHaveBeenCalledTimes(1);
      expect(onChanged).toHaveBeenCalledTimes(1);
      expect(api.archiveRule).toHaveBeenCalledTimes(1);
    }
  );
});

describe("expense categories: a write that may have been saved", () => {
  it.each(DOUBTS)(
    "creating with %s reads the list once, keeps the form open with what was typed and sends nothing again",
    async (_label, fault) => {
      renderCategories();
      const failure = fault();
      api.createCategory.mockRejectedValueOnce(failure);
      const read = deferred<boolean>();
      onReload.mockReturnValueOnce(read.promise);
      const user = userEvent.setup();

      await typeAndSave(user, "Nova categoria");

      await waitFor(() => {
        expect(onReload).toHaveBeenCalledTimes(1);
      });
      expect(
        within(screen.getByTestId("form")).queryByText(
          expenseErrorMessage(failure, "category-create")
        )
      ).toBeNull();
      read.resolve(true);

      const form = await screen.findByTestId("form");
      await waitFor(() => {
        expect(form.textContent).toContain(CHANGE_FAULT_UNKNOWN);
      });
      expect(form.textContent).toContain(
        expenseErrorMessage(failure, "category-create")
      );
      expect(draftInput().value).toBe("digitado");
      expect(onReload).toHaveBeenCalledTimes(1);
      expect(api.createCategory).toHaveBeenCalledTimes(1);
      expectNoSuccessNotice();
    }
  );

  it("a 400 reads nothing", async () => {
    renderCategories();
    const failure = badRequest();
    api.createCategory.mockRejectedValueOnce(failure);
    const user = userEvent.setup();

    await typeAndSave(user, "Nova categoria");

    await waitFor(() => {
      expect(screen.getByTestId("form").textContent).toContain(
        expenseErrorMessage(failure, "category-create")
      );
    });
    expect(onReload).not.toHaveBeenCalled();
    expect(draftInput().value).toBe("digitado");
  });

  it("a read that fails keeps the rows and the notice of the write", async () => {
    renderCategories();
    const failure = noAnswer();
    api.createCategory.mockRejectedValueOnce(failure);
    onReload.mockResolvedValueOnce(false);
    const user = userEvent.setup();

    await typeAndSave(user, "Nova categoria");

    await waitFor(() => {
      expect(screen.getByTestId("form").textContent).toContain(
        expenseErrorMessage(failure, "category-create")
      );
    });
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Frete")).toBeTruthy();
    expect(draftInput().value).toBe("digitado");
    expectNoSuccessNotice();
  });

  it.each(DOUBTS)(
    "archiving with %s reads the list once and the notice says it may have been saved",
    async (_label, fault) => {
      renderCategories();
      const failure = fault();
      api.archiveCategory.mockRejectedValueOnce(failure);
      const user = userEvent.setup();

      await user.click(
        screen.getByRole("button", { name: "Mais ações para Frete" })
      );
      await user.click(
        await screen.findByRole("menuitem", {
          hidden: true,
          name: "Arquivar categoria Frete",
        })
      );

      await screen.findByText(expenseErrorMessage(failure, "category-archive"));
      expect(onReload).toHaveBeenCalledTimes(1);
      expect(api.archiveCategory).toHaveBeenCalledTimes(1);
    }
  );

  it.each(DOUBTS)(
    "restoring with %s reads the list once and the notice says it may have been saved",
    async (_label, fault) => {
      renderCategories(categoryOf({ status: "archived" }));
      const failure = fault();
      api.restoreCategory.mockRejectedValueOnce(failure);
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
      await user.click(
        await screen.findByRole("button", { name: "Mais ações para Frete" })
      );
      await user.click(
        await screen.findByRole("menuitem", {
          hidden: true,
          name: "Restaurar categoria Frete",
        })
      );

      await screen.findByText(expenseErrorMessage(failure, "category-restore"));
      expect(onReload).toHaveBeenCalledTimes(1);
      expect(api.restoreCategory).toHaveBeenCalledTimes(1);
    }
  );

  it.each(DOUBTS)(
    "renaming with %s reads the list once, keeps the form open with what was typed and sends nothing again",
    async (_label, fault) => {
      renderCategories();
      const failure = fault();
      api.renameCategory.mockRejectedValueOnce(failure);
      const user = userEvent.setup();

      await user.click(
        screen.getByRole("button", { name: "Mais ações para Frete" })
      );
      await user.click(
        await screen.findByRole("menuitem", {
          hidden: true,
          name: "Renomear categoria Frete",
        })
      );
      await user.type(await screen.findByLabelText("Rascunho"), "digitado");
      await user.click(screen.getByRole("button", { name: "salvar" }));

      const form = await screen.findByTestId("form");
      await waitFor(() => {
        expect(form.textContent).toContain(
          expenseErrorMessage(failure, "category-rename")
        );
      });
      expect(onReload).toHaveBeenCalledTimes(1);
      expect(draftInput().value).toBe("digitado");
      expect(api.renameCategory).toHaveBeenCalledTimes(1);
    }
  );
});
