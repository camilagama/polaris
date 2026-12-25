// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "../lib/unsent-work";
import { LimitHelp } from "../subscription/limit-help";
import { GoalCreateForm, GoalEditForm } from "./goal-form";
import { type GoalDraft, newGoalDraft } from "./goal-model";

// opening a popup on a busy machine takes longer than the 1 s and 5 s defaults
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 20_000 });

const MONTH = "2026-12";
const PERIOD_BUTTON = /^Período da meta/;
const KIND_FIELD = { name: /O que medir/ };
const TARGET_FIELD = { name: /^Valor da meta/ };
const TOO_FAR = "O início pode ser no máximo um ano à frente.";

const GOAL = {
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: "Meta de novembro",
  target: "5000.00",
} as GoalReadModel;

const onCancel = vi.fn();
const onDismiss = vi.fn();
const keepFocus = () => true;
const ignoreDraft = () => undefined;
const saved = () => Promise.resolve(true);

type CreateProps = Partial<Parameters<typeof GoalCreateForm>[0]>;

function renderCreate(props: CreateProps = {}) {
  return render(
    <GoalCreateForm
      disabled={false}
      feedback={null}
      finalFocus={keepFocus}
      month={MONTH}
      onCancel={onCancel}
      onDismiss={onDismiss}
      onDraftChange={ignoreDraft}
      onSave={saved}
      open
      saving={false}
      today="2026-12-01"
      {...props}
    />
  );
}

function renderEdit(disabled = false) {
  return render(
    <GoalEditForm
      disabled={disabled}
      goal={GOAL}
      onCancel={onCancel}
      onSave={saved}
      saving={false}
    />
  );
}

const target = () =>
  screen.getByRole<HTMLInputElement>("textbox", TARGET_FIELD);

function typeTarget(value: string) {
  fireEvent.change(target(), { target: { value } });
}

afterEach(() => {
  cleanup();
  onCancel.mockReset();
  onDismiss.mockReset();
});

describe("GoalCreateForm com um comando em andamento", () => {
  it("não deixa trocar o que medir nem o período", async () => {
    const user = userEvent.setup();
    renderCreate({ disabled: true });

    await user.click(screen.getByRole("button", { name: PERIOD_BUTTON }));

    expect(
      screen.getByRole<HTMLButtonElement>("combobox", KIND_FIELD).disabled
    ).toBe(true);
    expect(screen.queryByRole("button", { name: "Limpar" })).toBeNull();
  });
});

describe("GoalCreateForm no limite do plano", () => {
  it("'Conhecer o Pro' dentro do formulário fecha como o Esc, guardando o rascunho", () => {
    renderCreate({
      feedback: { kind: "error", text: "Limite de metas atingido." },
      feedbackExtra: <LimitHelp help={{ action: "upgrade", usage: null }} />,
    });

    fireEvent.click(screen.getByRole("link", { name: "Conhecer o Pro" }));

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe("GoalCreateForm: o erro do período", () => {
  it("sai quando a pessoa muda o período", async () => {
    const user = userEvent.setup();
    const kept: GoalDraft = {
      ...newGoalDraft(MONTH),
      endsOn: "2028-01-31",
      startsOn: "2028-01-01",
      target: "5000,00",
    };
    renderCreate({ keptDraft: kept });
    const form = screen.getByRole("dialog").querySelector("form");
    fireEvent.submit(form as HTMLFormElement);
    expect(screen.getByText(TOO_FAR)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: PERIOD_BUTTON }));
    await user.click(await screen.findByRole("button", { name: "Limpar" }));

    await waitFor(() => expect(screen.queryByText(TOO_FAR)).toBeNull());
  });
});

describe("GoalEditForm", () => {
  it("segura a troca de versão quando só o valor mudou", () => {
    renderEdit();
    expect(hasUnsentWork()).toBe(false);
    typeTarget("6000,00");
    expect(hasUnsentWork()).toBe(true);
  });

  it("o erro do valor sai quando a pessoa volta a digitar", async () => {
    renderEdit();
    typeTarget("abc");
    fireEvent.submit(screen.getByRole("form"));
    await waitFor(() =>
      expect(target().getAttribute("aria-invalid")).toBe("true")
    );

    typeTarget("6000,00");

    expect(target().getAttribute("aria-invalid")).not.toBe("true");
  });

  it("com um comando em andamento, desliga o valor, Cancelar edição e Salvar alterações", () => {
    renderEdit(true);
    expect(target().disabled).toBe(true);
    for (const name of ["Cancelar edição", "Salvar alterações"]) {
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name }).disabled
      ).toBe(true);
    }
  });
});
