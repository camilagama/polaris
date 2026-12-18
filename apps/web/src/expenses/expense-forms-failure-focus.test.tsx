// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useCallback } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/ui/dialog";
import { browserConnection } from "../lib/browser-connection";
import { focusLater } from "../lib/focus";
import { SAVING_TEXT } from "../lib/save-text";
import { ExpenseCategoryForm } from "./expense-category-form";
import type { ExpenseAction } from "./expense-errors";
import { ExpenseForm } from "./expense-form";
import { useRefusalNoticeFocus } from "./feedback-focus";
import { ExpenseRuleForm } from "./expense-rule-form";
import { type Feedback, useCommandRunner } from "./use-command-runner";

const renameCategory = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: { renameCategory: (i: unknown) => renameCategory(i) },
  },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { ExpenseCategoriesPanel } from "./expense-categories-panel";

const TODAY = "2026-11-27";
const CATEGORY_ID = "f0000000-0000-4000-8000-000000000001";
const category = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  groupKey: "operational",
  id: CATEGORY_ID,
  name: "Frete",
  organizationId: "org_1",
  status: "active",
  systemKey: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
} as ExpenseCategoryReadModel;

const expenseDraft = {
  amount: "10,00",
  categoryId: CATEGORY_ID,
  competenceOn: TODAY,
  description: "Aluguel",
  payee: "",
};

const ruleDraft = {
  ...expenseDraft,
  endsOn: "",
  frequency: "monthly" as const,
  startsOn: TODAY,
};

const noop = () => undefined;

const ALREADY_USED = /Já existe uma categoria com esse nome/;
const WHOLE_SENTENCE = /A lista foi atualizada\./;

/** The read of the list that follows a conflict, ended when the test says so. */
function deferredRead() {
  let finish: (read: boolean) => void = noop;
  const promise = new Promise<boolean>((done) => {
    finish = done;
  });
  return { finish: () => finish(true), wait: () => promise };
}

/** What the command in flight will say when the test lets it end: one rejection per press of the submit button. */
const inFlight: ((reason: unknown) => void)[] = [];

interface Screen {
  feedback: Feedback | null;
  saving: boolean;
  send: () => Promise<boolean>;
  sent: () => Promise<void>;
}

/** The command runner of the panels, with a command that waits for the test to refuse it. */
function Harness({
  action,
  children,
}: {
  action: ExpenseAction;
  children: (screen: Screen) => ReactNode;
}) {
  const { busy, feedback, run } = useCommandRunner();
  const send = useCallback(
    async () =>
      (await run(
        "command",
        action,
        () =>
          new Promise<never>((_, reject) => {
            releaseFocus();
            inFlight.push(reject);
          })
      )) === "ok",
    [action, run]
  );
  const sent = useCallback(async () => {
    await send();
  }, [send]);
  return (
    <Dialog open>
      {children({ feedback, saving: busy !== null, send, sent })}
    </Dialog>
  );
}

function ExpenseCase() {
  return (
    <Harness action="save">
      {({ feedback, saving, send }) => (
        <ExpenseForm
          categories={[category]}
          disabled={saving}
          editing={null}
          feedback={feedback}
          keptDraft={expenseDraft}
          onCancel={noop}
          onDraftChange={noop}
          onSave={send}
          saving={saving}
          today={TODAY}
        />
      )}
    </Harness>
  );
}

function RuleCase() {
  return (
    <Harness action="rule-save">
      {({ feedback, saving, send }) => (
        <ExpenseRuleForm
          categories={[category]}
          disabled={saving}
          editing={null}
          feedback={feedback}
          keptDraft={ruleDraft}
          onCancel={noop}
          onDraftChange={noop}
          onSave={send}
          saving={saving}
          today={TODAY}
        />
      )}
    </Harness>
  );
}

function CategoryCase() {
  return (
    <Harness action="category-create">
      {({ feedback, saving, sent }) => (
        <ExpenseCategoryForm
          editing={null}
          feedback={feedback}
          keptDraft={{ group: "operational", name: "Embalagem" }}
          onCancel={noop}
          onDraftChange={noop}
          onSave={sent}
          saving={saving}
        />
      )}
    </Harness>
  );
}

const CASES = [
  {
    action: "save",
    Case: ExpenseCase,
    field: "Descrição",
    submit: "Registrar despesa",
    title: "Nova despesa",
  },
  {
    action: "rule-save",
    Case: RuleCase,
    field: "Descrição",
    submit: "Criar despesa recorrente",
    title: "Nova despesa recorrente",
  },
  {
    action: "category-create",
    Case: CategoryCase,
    field: "Nome da categoria",
    submit: "Adicionar categoria",
    title: "Nova categoria",
  },
] as const satisfies readonly {
  action: ExpenseAction;
  Case: () => ReactNode;
  field: string;
  submit: string;
  title: string;
}[];

/** A turn of the event loop for what the command left to do, then a timer queued after the one the form queued for the focus. */
async function focusHadItsTurn() {
  await new Promise<void>((done) => setImmediate(done));
  await new Promise<void>((done) => focusLater(done));
}

/**
 * The browser drops the focus of a control that turns `disabled` while it has it, and happy-dom keeps it (and `blur()`
 * does nothing on a disabled control). The command starts before React draws the `disabled`, so that is when the test
 * lets the focus go.
 */
function releaseFocus() {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

async function refuseWhileSaving(
  user: ReturnType<typeof userEvent.setup>,
  submit: string,
  error: Error
) {
  await user.click(screen.getByRole("button", { name: submit }));
  await screen.findByRole("button", { name: SAVING_TEXT });
  expect(document.activeElement).not.toBe(
    screen.getByRole("button", { name: SAVING_TEXT })
  );
  inFlight.shift()?.(error);
}

const theAlert = () =>
  screen.getByRole("alert").closest<HTMLElement>("[tabindex]");

const focusIsOnTheAlert = () =>
  waitFor(() => {
    const alert = theAlert();
    expect(alert).not.toBeNull();
    expect(document.activeElement).toBe(alert);
  });

beforeEach(() => {
  inFlight.length = 0;
  vi.spyOn(browserConnection, "isOnline").mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  renameCategory.mockReset();
});

describe.each(CASES)(
  "$title: a recusa do servidor",
  ({ Case, field, submit, title }) => {
    it("deixa o diálogo aberto com o que foi digitado e leva o foco ao aviso", async () => {
      render(<Case />);
      const user = userEvent.setup();

      await refuseWhileSaving(user, submit, new Error("falhou"));

      await focusIsOnTheAlert();
      expect(screen.getByRole("heading", { name: title })).toBeTruthy();
      expect((screen.getByLabelText(field) as HTMLInputElement).value).not.toBe(
        ""
      );
    });

    it("digitar num campo não tira o foco de onde está", async () => {
      render(<Case />);
      const user = userEvent.setup();
      await refuseWhileSaving(user, submit, new Error("falhou"));
      await focusIsOnTheAlert();

      const input = screen.getByLabelText(field);
      await user.type(input, "x");
      await focusHadItsTurn();

      expect(document.activeElement).toBe(input);
    });

    it("a segunda recusa, com o mesmo texto, leva o foco ao aviso outra vez", async () => {
      render(<Case />);
      const user = userEvent.setup();
      await refuseWhileSaving(user, submit, new Error("falhou"));
      await focusIsOnTheAlert();
      screen.getByLabelText(field).focus();
      expect(document.activeElement).not.toBe(theAlert());

      await refuseWhileSaving(user, submit, new Error("falhou"));

      await focusIsOnTheAlert();
    });
  }
);

describe("Renomear categoria com nome já usado", () => {
  it("o foco termina no aviso depois da releitura", async () => {
    const reread = deferredRead();
    renameCategory.mockImplementation(() => {
      releaseFocus();
      return Promise.reject(
        Object.assign(new Error("version_conflict"), {
          code: "CONFLICT",
          data: { reason: "version_conflict" },
          status: 409,
        })
      );
    });
    render(
      <ExpenseCategoriesPanel
        onReload={reread.wait}
        onUpsert={noop}
        organizationId="org_1"
        state={{ categories: [category], error: null, isLoading: false }}
      />
    );
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Frete" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Renomear categoria Frete" })
    );
    const name = await screen.findByLabelText("Nome da categoria");
    await user.clear(name);
    await user.type(name, "Transporte");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByText(ALREADY_USED);
    releaseFocus();

    reread.finish();

    await screen.findByText(WHOLE_SENTENCE);
    await focusIsOnTheAlert();
  });
});

describe("o que fica como estava", () => {
  it("erro de validação leva o foco ao primeiro campo inválido e não sai nada", async () => {
    const send = vi.fn();
    render(
      <Dialog open>
        <ExpenseForm
          categories={[category]}
          disabled={false}
          editing={null}
          feedback={null}
          keptDraft={{ ...expenseDraft, amount: "" }}
          onCancel={noop}
          onDraftChange={noop}
          onSave={send}
          saving={false}
          today={TODAY}
        />
      </Dialog>
    );

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Registrar despesa" }));

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText("Valor"));
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("na despesa recorrente, o erro de validação leva o foco ao primeiro campo inválido e não sai nada", async () => {
    const send = vi.fn();
    render(
      <Dialog open>
        <ExpenseRuleForm
          categories={[category]}
          disabled={false}
          editing={null}
          feedback={null}
          keptDraft={{ ...ruleDraft, amount: "" }}
          onCancel={noop}
          onDraftChange={noop}
          onSave={send}
          saving={false}
          today={TODAY}
        />
      </Dialog>
    );

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Criar despesa recorrente" }));

    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByLabelText("Valor de cada ocorrência")
      );
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("na categoria, o erro de validação leva o foco ao nome e não sai nada", async () => {
    const send = vi.fn();
    render(
      <Dialog open>
        <ExpenseCategoryForm
          editing={null}
          feedback={null}
          keptDraft={{ group: "operational", name: "" }}
          onCancel={noop}
          onDraftChange={noop}
          onSave={send}
          saving={false}
        />
      </Dialog>
    );

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Adicionar categoria" }));

    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByLabelText("Nome da categoria")
      );
    });
    expect(send).not.toHaveBeenCalled();
  });
});

function ClosingNotice() {
  const notice = useRefusalNoticeFocus({ kind: "error", text: "Recusou." });
  return (
    <div data-closed="" data-testid="closing">
      <div ref={notice} role="alert" tabIndex={-1}>
        Recusou.
      </div>
    </div>
  );
}

describe("useRefusalNoticeFocus", () => {
  it("deixa em paz o aviso de um diálogo que está fechando", async () => {
    render(<ClosingNotice />);

    await focusHadItsTurn();

    expect(document.activeElement).toBe(document.body);
  });
});
