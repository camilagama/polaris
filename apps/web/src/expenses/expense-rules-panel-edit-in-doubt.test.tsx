// @vitest-environment happy-dom
import type { ExpenseRuleReadModel } from "@polaris/contracts";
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
import type { ExpenseRuleForm } from "./expense-rule-form";

const api = vi.hoisted(() => ({
  listRules: vi.fn(),
  restoreRule: vi.fn(),
  updateRule: vi.fn(),
}));
const connection = { online: true };

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      listRules: api.listRules,
      restoreRule: api.restoreRule,
      updateRule: api.updateRule,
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

const SAVED_ENTRY = {
  amount: "12,00",
  categoryId: "c1",
  description: "Aluguel",
  endsOn: null,
  frequency: "monthly" as const,
  payee: null,
  startsOn: "2026-12-01",
};

vi.mock("./expense-rule-form", () => ({
  ExpenseRuleForm: ({
    editing,
    feedback,
    onCancel,
    onSave,
  }: ComponentProps<typeof ExpenseRuleForm>) => {
    const submit = useCallback(() => {
      onSave(SAVED_ENTRY);
    }, [onSave]);
    return (
      <div data-testid="form">
        <p>{editing?.description ?? "nova"}</p>
        <input aria-label="Rascunho" />
        <p>{feedback?.text}</p>
        <button onClick={submit} type="button">
          salvar
        </button>
        <button onClick={onCancel} type="button">
          cancelar
        </button>
      </div>
    );
  },
}));

import { ExpenseRulesPanel } from "./expense-rules-panel";

const organizationId = "org_1";
const onChanged = vi.fn();

const noAnswer = () => new TypeError("Failed to fetch");
const serverFault = () =>
  Object.assign(new Error("status 500"), {
    code: "INTERNAL_SERVER_ERROR",
    status: 500,
  });

const DOUBTS: ReadonlyArray<readonly [string, () => unknown]> = [
  ["no connection", noAnswer],
  ["a 500", serverFault],
];

const SUCCESS_TEXT = /Recorrente (atualizada|retomada)/;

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

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function renderRules(rule: ExpenseRuleReadModel) {
  api.listRules.mockResolvedValue({ rules: [rule] });
  render(
    <ExpenseRulesPanel
      categories={[]}
      enabled
      onChanged={onChanged}
      organizationId={organizationId}
      today="2026-12-01"
    />
  );
  await waitFor(() => {
    expect(api.listRules).toHaveBeenCalledTimes(1);
  });
  await waitFor(() => {
    expect(screen.queryByText("Carregando despesas recorrentes…")).toBeNull();
  });
  api.listRules.mockClear();
}

beforeEach(() => {
  connection.online = true;
  vi.spyOn(browserConnection, "isOnline").mockImplementation(
    () => connection.online
  );
  onChanged.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const mock of [...Object.values(api), onChanged]) {
    mock.mockReset();
  }
});

describe("recurring expenses: editing a rule whose answer was not confirmed", () => {
  it.each(DOUBTS)(
    "saving with %s reads the list once, keeps the form open with what was typed, sends nothing again and never says it saved",
    async (_label, fault) => {
      await renderRules(ruleOf());
      api.updateRule.mockRejectedValueOnce(fault());
      const read = deferred<{ rules: ExpenseRuleReadModel[] }>();
      api.listRules.mockReturnValueOnce(read.promise);
      const user = userEvent.setup();

      await user.click(
        screen.getByRole("button", {
          name: "Editar despesa recorrente Aluguel",
        })
      );
      await user.type(await screen.findByLabelText("Rascunho"), "digitado");
      await user.click(screen.getByRole("button", { name: "salvar" }));

      await waitFor(() => {
        expect(api.listRules).toHaveBeenCalledTimes(1);
      });
      expect(
        within(screen.getByTestId("form")).queryByText(CHANGE_FAULT_UNKNOWN)
      ).toBeNull();
      read.resolve({ rules: [ruleOf({ amount: "12.00", version: 4 })] });

      const form = await screen.findByTestId("form");
      await waitFor(() => {
        expect(form.textContent).toContain(CHANGE_FAULT_UNKNOWN);
      });
      expect(screen.getByLabelText<HTMLInputElement>("Rascunho").value).toBe(
        "digitado"
      );
      expect(api.updateRule).toHaveBeenCalledTimes(1);
      expect(api.updateRule).toHaveBeenCalledWith(
        expect.objectContaining({ expectedVersion: 3, id: "rule-a" })
      );
      expect(api.listRules).toHaveBeenCalledTimes(1);
      expect(onChanged).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(SUCCESS_TEXT)).toBeNull();
    }
  );
});

describe("recurring expenses: resuming a paused rule whose answer was not confirmed", () => {
  it.each(DOUBTS)(
    "resuming with %s reads the list once, the notice says it may have been saved and nothing is sent again",
    async (_label, fault) => {
      await renderRules(ruleOf({ status: "archived", version: 4 }));
      api.restoreRule.mockRejectedValueOnce(fault());
      const read = deferred<{ rules: ExpenseRuleReadModel[] }>();
      api.listRules.mockReturnValueOnce(read.promise);
      const user = userEvent.setup();

      await user.click(screen.getByRole("tab", { name: "Pausadas" }));
      await user.click(
        screen.getByRole("button", { name: "Mais ações para Aluguel" })
      );
      await user.click(
        await screen.findByRole("menuitem", {
          hidden: true,
          name: "Retomar despesa recorrente Aluguel",
        })
      );

      await waitFor(() => {
        expect(api.listRules).toHaveBeenCalledTimes(1);
      });
      expect(screen.queryByText(CHANGE_FAULT_UNKNOWN)).toBeNull();
      expect(screen.getByText("Retomando…")).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Mais ações para Aluguel" })
      ).toHaveProperty("disabled", true);
      read.resolve({ rules: [ruleOf({ status: "active", version: 5 })] });

      await screen.findByText(CHANGE_FAULT_UNKNOWN);
      expect(
        screen.getByText("Nenhuma despesa recorrente pausada.")
      ).toBeTruthy();
      expect(api.restoreRule).toHaveBeenCalledTimes(1);
      expect(api.restoreRule).toHaveBeenCalledWith({
        expectedVersion: 4,
        id: "rule-a",
        organizationId,
      });
      expect(api.listRules).toHaveBeenCalledTimes(1);
      expect(onChanged).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(SUCCESS_TEXT)).toBeNull();
    }
  );
});
