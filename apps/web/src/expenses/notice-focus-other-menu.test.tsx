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

const archiveCategory = vi.fn();
const archiveRule = vi.fn();
const listRules = vi.fn();
const focusQueue: Array<() => void> = [];

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      archiveCategory: (input: unknown) => archiveCategory(input),
      archiveRule: (input: unknown) => archiveRule(input),
      listRules: (input: unknown) => listRules(input),
    },
  },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/focus", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/focus")>()),
  focusLater: (focus: () => void) => {
    focusQueue.push(focus);
  },
}));

import { ExpenseCategoriesPanel } from "./expense-categories-panel";
import { ExpenseRulesPanel } from "./expense-rules-panel";
import { focusNoticeIfFocusLost } from "./notice-focus";

const organizationId = "org_1";

function category(id: string, name: string): ExpenseCategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    groupKey: "operational",
    id,
    name,
    organizationId,
    status: "active",
    systemKey: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

function rule(id: string, description: string, status = "active") {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryName: "Aluguel e contas",
    description,
    endsOn: null,
    frequency: "monthly",
    id,
    nextOccurrenceOn: "2026-12-05",
    payee: null,
    startsOn: "2026-01-05",
    status,
    version: status === "active" ? 1 : 2,
  } as unknown as ExpenseRuleReadModel;
}

const FRETE = category("f0000000-0000-4000-8000-000000000001", "Frete");
const SEGURO = category("f0000000-0000-4000-8000-000000000002", "Seguro");

function CategoriesHarness() {
  const [categories, setCategories] = useState([FRETE, SEGURO]);
  const onUpsert = useCallback((next: ExpenseCategoryReadModel) => {
    setCategories((all) => all.map((c) => (c.id === next.id ? next : c)));
  }, []);
  const onReload = useCallback(() => Promise.resolve(true), []);
  return (
    <ExpenseCategoriesPanel
      onReload={onReload}
      onUpsert={onUpsert}
      organizationId={organizationId}
      state={{ categories, error: null, isLoading: false }}
    />
  );
}

const onChanged = () => Promise.resolve();

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function deferredFailure() {
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<never>((_, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

function flushFocus() {
  for (const focus of focusQueue.splice(0)) {
    focus();
  }
}

const noticeWith = (text: string) => {
  const notice = screen.getByText(text).closest<HTMLElement>("[tabindex]");
  if (!notice) {
    throw new Error(`no focusable notice around "${text}"`);
  }
  return notice;
};

beforeEach(() => {
  focusQueue.length = 0;
  vi.spyOn(browserConnection, "isOnline").mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const mock of [archiveCategory, archiveRule, listRules]) {
    mock.mockReset();
  }
});

describe("Categorias: the menu of another row keeps the focus", () => {
  it("when the answer arrives while it is open", async () => {
    const pending = deferred<{ category: ExpenseCategoryReadModel }>();
    archiveCategory.mockReturnValue(pending.promise);
    render(<CategoriesHarness />);
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Frete" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Arquivar categoria Frete" })
    );

    pending.resolve({ category: { ...FRETE, status: "archived", version: 2 } });
    await screen.findByText("Categoria “Frete” arquivada.");
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Seguro" })
    );
    const item = await screen.findByRole("menuitem", {
      name: "Arquivar categoria Seguro",
    });
    item.focus();
    expect(focusQueue.length).toBeGreaterThan(0);
    flushFocus();

    expect(document.activeElement).toBe(item);
  });

  it("but not the notice when the focus is in the menu of the row itself", async () => {
    const pending = deferred<{ category: ExpenseCategoryReadModel }>();
    archiveCategory.mockReturnValue(pending.promise);
    render(<CategoriesHarness />);
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Frete" })
    );
    const item = await screen.findByRole("menuitem", {
      name: "Arquivar categoria Frete",
    });
    await user.click(item);
    pending.resolve({ category: { ...FRETE, status: "archived", version: 2 } });
    await screen.findByText("Categoria “Frete” arquivada.");
    flushFocus();

    await waitFor(() => {
      expect(document.activeElement).toBe(
        noticeWith("Categoria “Frete” arquivada.")
      );
    });
  });

  it("o aviso de falha não tira o foco do menu de outra linha", async () => {
    const pending = deferredFailure();
    archiveCategory.mockReturnValue(pending.promise);
    render(<CategoriesHarness />);
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Frete" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Arquivar categoria Frete" })
    );

    pending.reject(new Error("falhou"));
    await screen.findByRole("alert");
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Seguro" })
    );
    const item = await screen.findByRole("menuitem", {
      name: "Arquivar categoria Seguro",
    });
    item.focus();
    expect(focusQueue.length).toBeGreaterThan(0);
    flushFocus();

    expect(document.activeElement).toBe(item);
  });

  it("o aviso de falha toma o foco quando ele está no menu da própria linha", async () => {
    const pending = deferredFailure();
    archiveCategory.mockReturnValue(pending.promise);
    render(<CategoriesHarness />);
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Frete" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Arquivar categoria Frete" })
    );

    pending.reject(new Error("falhou"));
    const notice = (await screen.findByRole("alert")).closest<HTMLElement>(
      "[tabindex]"
    );
    flushFocus();

    await waitFor(() => expect(document.activeElement).toBe(notice));
  });
});

describe("Recorrentes: the menu of another row keeps the focus", () => {
  it("when the answer arrives while it is open", async () => {
    const pending = deferred<{ rule: ExpenseRuleReadModel }>();
    archiveRule.mockReturnValue(pending.promise);
    listRules.mockResolvedValue({
      rules: [rule("rule-a", "Aluguel"), rule("rule-b", "Internet")],
    });
    render(
      <ExpenseRulesPanel
        categories={[]}
        enabled
        onChanged={onChanged}
        organizationId={organizationId}
        today="2026-12-01"
      />
    );
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Aluguel" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        hidden: true,
        name: "Pausar despesa recorrente Aluguel",
      })
    );

    pending.resolve({ rule: rule("rule-a", "Aluguel", "archived") });
    await screen.findByText("Recorrente pausada.");
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Internet" })
    );
    const item = await screen.findByRole("menuitem", {
      hidden: true,
      name: "Pausar despesa recorrente Internet",
    });
    item.focus();
    expect(focusQueue.length).toBeGreaterThan(0);
    flushFocus();

    expect(document.activeElement).toBe(item);
  });

  it("o aviso de falha não tira o foco do menu de outra linha", async () => {
    const pending = deferredFailure();
    archiveRule.mockReturnValue(pending.promise);
    listRules.mockResolvedValue({
      rules: [rule("rule-a", "Aluguel"), rule("rule-b", "Internet")],
    });
    render(
      <ExpenseRulesPanel
        categories={[]}
        enabled
        onChanged={onChanged}
        organizationId={organizationId}
        today="2026-12-01"
      />
    );
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Aluguel" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        hidden: true,
        name: "Pausar despesa recorrente Aluguel",
      })
    );

    pending.reject(new Error("falhou"));
    await screen.findByRole("alert");
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Internet" })
    );
    const item = await screen.findByRole("menuitem", {
      hidden: true,
      name: "Pausar despesa recorrente Internet",
    });
    item.focus();
    expect(focusQueue.length).toBeGreaterThan(0);
    flushFocus();

    expect(document.activeElement).toBe(item);
  });

  it("o aviso de sucesso toma o foco quando ele está no menu da própria linha", async () => {
    const pending = deferred<{ rule: ExpenseRuleReadModel }>();
    archiveRule.mockReturnValue(pending.promise);
    listRules.mockResolvedValue({
      rules: [rule("rule-a", "Aluguel"), rule("rule-b", "Internet")],
    });
    render(
      <ExpenseRulesPanel
        categories={[]}
        enabled
        onChanged={onChanged}
        organizationId={organizationId}
        today="2026-12-01"
      />
    );
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Aluguel" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        hidden: true,
        name: "Pausar despesa recorrente Aluguel",
      })
    );

    pending.resolve({ rule: rule("rule-a", "Aluguel", "archived") });
    await screen.findByText("Recorrente pausada.");
    flushFocus();

    await waitFor(() => {
      expect(document.activeElement).toBe(noticeWith("Recorrente pausada."));
    });
  });
});

describe("focusNoticeIfFocusLost on a drawn list", () => {
  function drawList() {
    document.body.innerHTML = `
      <div data-row="a"><button id="trigger-a" type="button">A</button></div>
      <div data-row="b"><button id="trigger-b" type="button">B</button></div>
      <button id="outside" type="button">Fora</button>
      <div id="menu-a" role="menu" aria-labelledby="trigger-a" tabindex="-1"><button id="item-a" role="menuitem" type="button">a</button></div>
      <div id="menu-b" role="menu" aria-labelledby="trigger-b" tabindex="-1"><button id="item-b" role="menuitem" type="button">b</button></div>
      <div id="notice" tabindex="-1"></div>`;
    return { current: document.getElementById("notice") };
  }
  const focusOn = (id: string) => document.getElementById(id)?.focus();
  const run = (notice: ReturnType<typeof drawList>) => {
    focusNoticeIfFocusLost(notice, '[data-row="a"]');
    flushFocus();
  };

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it.each([
    ["the body", () => (document.activeElement as HTMLElement).blur()],
    ["the button of the row", () => focusOn("trigger-a")],
    ["the menu of the row", () => focusOn("item-a")],
  ])("the notice takes it from %s", (_name, place) => {
    const notice = drawList();
    focusOn("item-b");
    place();

    run(notice);

    expect(document.activeElement?.id).toBe("notice");
  });

  it("the notice takes it from a menu whose button left the list", () => {
    const notice = drawList();
    document.getElementById("trigger-a")?.remove();
    focusOn("item-a");

    run(notice);

    expect(document.activeElement?.id).toBe("notice");
  });

  it("the notice takes it from a menu with no button to tie it to", () => {
    const notice = drawList();
    document.getElementById("menu-b")?.removeAttribute("aria-labelledby");
    focusOn("item-b");

    run(notice);

    expect(document.activeElement?.id).toBe("notice");
  });

  it.each([
    ["a control outside the list", "outside"],
    ["the menu of another row", "item-b"],
    ["the button of another row", "trigger-b"],
  ])("the focus stays on %s", (_name, id) => {
    const notice = drawList();
    focusOn(id);

    run(notice);

    expect(document.activeElement?.id).toBe(id);
  });
});
