// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalCreateForm } from "./goal-form";
import { type GoalDraft, newGoalDraft } from "./goal-model";

const PERIOD_BUTTON = /^Período da meta/;
const SLOW_FIND = { timeout: 10_000 };
const LONG_JOURNEY = 20_000;

const keepFocus = () => true;

function renderCreate(keptDraft?: GoalDraft) {
  return render(
    <GoalCreateForm
      disabled={false}
      feedback={null}
      finalFocus={keepFocus}
      keptDraft={keptDraft}
      month="2026-12"
      onCancel={vi.fn()}
      onDismiss={vi.fn()}
      onDraftChange={vi.fn()}
      onSave={vi.fn()}
      open
      saving={false}
      today="2026-12-26"
    />
  );
}

const startsIn = (month: string) =>
  screen.queryByText(
    `Começa em ${month} e mede os mesmos números do Resultado.`
  );

const day = (iso: string) =>
  document.querySelector<HTMLButtonElement>(`button[data-day="${iso}"]`);

afterEach(cleanup);

describe("Nova meta: a linha 'Começa em'", () => {
  it("segue o início do período escolhido no campo e volta ao mês de hoje sem período", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    renderCreate();
    expect(startsIn("dezembro de 2026")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: PERIOD_BUTTON }));
    await user.click(
      await screen.findByRole("button", { name: "Próximo mês" }, SLOW_FIND)
    );
    await user.click(day("2027-01-01") as HTMLButtonElement);
    await user.click(day("2027-01-31") as HTMLButtonElement);
    expect(startsIn("janeiro de 2027")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: PERIOD_BUTTON }));
    await user.click(
      await screen.findByRole("button", { name: "Limpar" }, SLOW_FIND)
    );
    expect(startsIn("dezembro de 2026")).toBeTruthy();
  });

  it("com um rascunho guardado, diz o mês do período que está no campo", () => {
    renderCreate({
      ...newGoalDraft("2026-12"),
      endsOn: "2027-02-10",
      startsOn: "2027-01-20",
    });
    expect(startsIn("janeiro de 2027")).toBeTruthy();
  });
});
