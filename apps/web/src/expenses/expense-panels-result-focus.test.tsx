// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";
import { focusLater } from "../lib/focus";
import { expenseErrorMessage } from "./expense-errors";

const archiveCategory = vi.fn();
const restoreCategory = vi.fn();
const archiveRule = vi.fn();
const restoreRule = vi.fn();
const listRules = vi.fn();
const connection = { online: true };

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      archiveCategory: (input: unknown) => archiveCategory(input),
      archiveRule: (input: unknown) => archiveRule(input),
      listRules: (input: unknown) => listRules(input),
      restoreCategory: (input: unknown) => restoreCategory(input),
      restoreRule: (input: unknown) => restoreRule(input),
    },
  },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

import { ExpenseCategoriesPanel } from "./expense-categories-panel";
import { ExpenseRulesPanel } from "./expense-rules-panel";

const organizationId = "org_1";
const FRETE = "f0000000-0000-4000-8000-000000000001";

function category(
  status: "active" | "archived",
  version = 1
): ExpenseCategoryReadModel {
  return {
    archivedAt: status === "archived" ? "2026-01-02T00:00:00.000Z" : null,
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id: FRETE,
    name: "Frete",
    organizationId,
    status,
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version,
  };
}

function rule(status: "active" | "archived", version = 1) {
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
    status,
    version,
  } as unknown as ExpenseRuleReadModel;
}

function CategoriesHarness({ initial }: { initial: ExpenseCategoryReadModel }) {
  const [categories, setCategories] = useState([initial]);
  const onUpsert = useCallback((next: ExpenseCategoryReadModel) => {
    setCategories([next]);
  }, []);
  const onReload = useCallback(() => Promise.resolve(true), []);
  return (
    <>
      <button type="button">Outro controle</button>
      <ExpenseCategoriesPanel
        onReload={onReload}
        onUpsert={onUpsert}
        organizationId={organizationId}
        state={{ categories, error: null, isLoading: false }}
      />
    </>
  );
}

const onChanged = () => Promise.resolve();

function RulesHarness() {
  return (
    <>
      <button type="button">Outro controle</button>
      <ExpenseRulesPanel
        categories={[]}
        enabled
        onChanged={onChanged}
        organizationId={organizationId}
        today="2026-12-01"
      />
    </>
  );
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

/** A turn of the event loop for what the command left to do, then a timer queued after the one the screen queued for the focus. */
async function focusHadItsTurn() {
  await new Promise<void>((done) => setImmediate(done));
  await new Promise<void>((done) => focusLater(done));
}

const noticeWith = (text: string) => {
  const notice = screen.getByText(text).closest<HTMLElement>("[tabindex]");
  if (!notice) {
    throw new Error(`no focusable notice around "${text}"`);
  }
  return notice;
};

const focusIsOn = (text: string) =>
  waitFor(() => {
    expect(document.activeElement).toBe(noticeWith(text));
  });

const outside = () => screen.getByRole("button", { name: "Outro controle" });

async function chooseCategoryItem(
  user: ReturnType<typeof userEvent.setup>,
  verb: "Arquivar" | "Restaurar"
) {
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Frete" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: `${verb} categoria Frete` })
  );
}

async function chooseRuleItem(
  user: ReturnType<typeof userEvent.setup>,
  verb: "Pausar" | "Retomar"
) {
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Aluguel" })
  );
  await user.click(
    await screen.findByRole("menuitem", {
      hidden: true,
      name: `${verb} despesa recorrente Aluguel`,
    })
  );
}

async function renderRules(initial: ExpenseRuleReadModel) {
  listRules.mockImplementation(() => Promise.resolve({ rules: [initial] }));
  render(<RulesHarness />);
  await waitFor(() => {
    expect(screen.queryByText("Carregando despesas recorrentes…")).toBeNull();
  });
}

beforeEach(() => {
  connection.online = true;
  vi.spyOn(browserConnection, "isOnline").mockImplementation(
    () => connection.online
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const mock of [
    archiveCategory,
    restoreCategory,
    archiveRule,
    restoreRule,
    listRules,
  ]) {
    mock.mockReset();
  }
});

describe("Categorias: the notice of the result takes the focus", () => {
  it("after Arquivar", async () => {
    archiveCategory.mockResolvedValue({ category: category("archived", 2) });
    render(<CategoriesHarness initial={category("active")} />);

    await chooseCategoryItem(userEvent.setup(), "Arquivar");

    await focusIsOn("Categoria “Frete” arquivada.");
  });

  it("after Restaurar", async () => {
    restoreCategory.mockResolvedValue({ category: category("active", 2) });
    render(<CategoriesHarness initial={category("archived")} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));

    await chooseCategoryItem(user, "Restaurar");

    await focusIsOn("Categoria “Frete” restaurada.");
  });

  it("when the command fails", async () => {
    archiveCategory.mockRejectedValue(new Error("falhou"));
    render(<CategoriesHarness initial={category("active")} />);

    await chooseCategoryItem(userEvent.setup(), "Arquivar");

    await focusIsOn(
      expenseErrorMessage(new Error("falhou"), "category-archive")
    );
  });

  it("not when the person went to another control while the command ran", async () => {
    const pending = deferred<{ category: ExpenseCategoryReadModel }>();
    archiveCategory.mockReturnValue(pending.promise);
    render(<CategoriesHarness initial={category("active")} />);
    await chooseCategoryItem(userEvent.setup(), "Arquivar");
    outside().focus();

    pending.resolve({ category: category("archived", 2) });
    await screen.findByText("Categoria “Frete” arquivada.");
    await focusHadItsTurn();

    expect(document.activeElement).toBe(outside());
  });

  it("not without a connection: nothing runs and the focus stays", async () => {
    connection.online = false;
    render(<CategoriesHarness initial={category("active")} />);
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Frete" })
    );
    const item = await screen.findByRole("menuitem", {
      name: "Arquivar categoria Frete",
    });
    item.focus();

    await user.click(item);
    await focusHadItsTurn();

    expect(archiveCategory).not.toHaveBeenCalled();
    expect(screen.queryByText("Categoria “Frete” arquivada.")).toBeNull();
    expect(document.activeElement).toBe(item);
  });
  it("not when the connection drops after the menu opened: the earlier notice stays where it is", async () => {
    archiveCategory.mockResolvedValue({ category: category("archived", 2) });
    render(<CategoriesHarness initial={category("active")} />);
    const user = userEvent.setup();
    await chooseCategoryItem(user, "Arquivar");
    await focusIsOn("Categoria “Frete” arquivada.");
    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Frete" })
    );
    const item = await screen.findByRole("menuitem", {
      name: "Restaurar categoria Frete",
    });
    connection.online = false;

    await user.click(item);
    await focusHadItsTurn();

    expect(restoreCategory).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(
      noticeWith("Categoria “Frete” arquivada.")
    );
  });
});

describe("Recorrentes: the notice of the result takes the focus", () => {
  it("after Pausar", async () => {
    archiveRule.mockResolvedValue({ rule: rule("archived", 2) });
    await renderRules(rule("active"));

    await chooseRuleItem(userEvent.setup(), "Pausar");

    await focusIsOn("Recorrente pausada.");
  });

  it("after Retomar", async () => {
    restoreRule.mockResolvedValue({ rule: rule("active", 2) });
    await renderRules(rule("archived"));
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Pausadas" }));

    await chooseRuleItem(user, "Retomar");

    await focusIsOn("Recorrente retomada. Próxima em 05/12/2026.");
  });

  it("when the command fails", async () => {
    archiveRule.mockRejectedValue(new Error("falhou"));
    await renderRules(rule("active"));

    await chooseRuleItem(userEvent.setup(), "Pausar");

    await focusIsOn(expenseErrorMessage(new Error("falhou"), "rule-archive"));
  });

  it("not when the person went to another control while the command ran", async () => {
    const pending = deferred<{ rule: ExpenseRuleReadModel }>();
    archiveRule.mockReturnValue(pending.promise);
    await renderRules(rule("active"));
    await chooseRuleItem(userEvent.setup(), "Pausar");
    outside().focus();

    pending.resolve({ rule: rule("archived", 2) });
    await screen.findByText("Recorrente pausada.");
    await focusHadItsTurn();

    expect(document.activeElement).toBe(outside());
  });

  it("not without a connection: nothing runs and the focus stays", async () => {
    connection.online = false;
    await renderRules(rule("active"));
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Aluguel" })
    );
    const item = await screen.findByRole("menuitem", {
      hidden: true,
      name: "Pausar despesa recorrente Aluguel",
    });
    item.focus();

    await user.click(item);
    await focusHadItsTurn();

    expect(archiveRule).not.toHaveBeenCalled();
    expect(screen.queryByText("Recorrente pausada.")).toBeNull();
    expect(document.activeElement).toBe(item);
  });
  it("not when the connection drops after the menu opened: the earlier notice stays where it is", async () => {
    archiveRule.mockImplementation(() => {
      listRules.mockResolvedValue({ rules: [rule("archived", 2)] });
      return Promise.resolve({ rule: rule("archived", 2) });
    });
    await renderRules(rule("active"));
    const user = userEvent.setup();
    await chooseRuleItem(user, "Pausar");
    await focusIsOn("Recorrente pausada.");
    await user.click(screen.getByRole("tab", { name: "Pausadas" }));
    await user.click(
      await screen.findByRole("button", {
        hidden: true,
        name: "Mais ações para Aluguel",
      })
    );
    const item = await screen.findByRole("menuitem", {
      hidden: true,
      name: "Retomar despesa recorrente Aluguel",
    });
    connection.online = false;

    await user.click(item);
    await focusHadItsTurn();

    expect(restoreRule).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(noticeWith("Recorrente pausada."));
  });
});
