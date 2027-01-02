// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateRangeField } from "../sales/sale-fields";
import { GoalCreateForm } from "./goal-form";
import { type GoalDraft, newGoalDraft } from "./goal-model";

const TODAY = "2026-12-15";
const YESTERDAY = "2026-12-14";
const MONTH = "2026-12";
const ENDED = "Escolha um período que ainda não terminou.";
const PERIOD_BUTTON = /^Período da meta/;
const TARGET_FIELD = { name: /^Valor da meta/ };
const SHORTCUT_GROUP = { name: "Atalhos do período" };
const SLOW_FIND = { timeout: 10_000 };
const LONG_JOURNEY = 20_000;

const onSave = vi.fn(() => Promise.resolve(true));
const keepFocus = () => true;
const noop = () => undefined;

function draftFor(period: Partial<GoalDraft>): GoalDraft {
  return { ...newGoalDraft(MONTH), target: "5000,00", ...period };
}

function renderCreate(keptDraft?: GoalDraft) {
  return render(
    <GoalCreateForm
      disabled={false}
      feedback={null}
      finalFocus={keepFocus}
      keptDraft={keptDraft}
      month={MONTH}
      onCancel={noop}
      onDismiss={noop}
      onDraftChange={noop}
      onSave={onSave}
      open
      saving={false}
      today={TODAY}
    />
  );
}

function submit() {
  const form = screen.getByRole("dialog").querySelector("form");
  if (!form) {
    throw new Error("o diálogo não tem formulário");
  }
  (document.activeElement as HTMLElement | null)?.blur();
  fireEvent.submit(form);
}

async function shortcutNames(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: PERIOD_BUTTON }));
  const group = await screen.findByRole("group", SHORTCUT_GROUP, SLOW_FIND);
  return within(group)
    .getAllByRole("button")
    .map((button) => button.textContent);
}

const periodFocused = () =>
  waitFor(() => expect(document.activeElement?.id).toBe("goal-create-period"));

afterEach(() => {
  cleanup();
  onSave.mockClear();
});

describe("Nova meta: os atalhos do período", () => {
  it("são só Hoje e Este mês", { timeout: LONG_JOURNEY }, async () => {
    const user = userEvent.setup();
    renderCreate();

    expect(await shortcutNames(user)).toEqual(["Hoje", "Este mês"]);
  });

  it("um DateRangeField sem atalhos escolhidos segue com os quatro de sempre", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    render(
      <DateRangeField
        from=""
        id="periodo"
        label="Período da meta"
        onChange={noop}
        to=""
        today={TODAY}
      />
    );

    expect(await shortcutNames(user)).toEqual([
      "Hoje",
      "7 dias",
      "Este mês",
      "Mês passado",
    ]);
  });
});

describe("Nova meta: período já encerrado", () => {
  it("término ontem é recusado no campo, com o foco nele, e nada é enviado", async () => {
    renderCreate(draftFor({ endsOn: YESTERDAY, startsOn: "2026-12-01" }));

    submit();

    expect(screen.getByText(ENDED)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
    await periodFocused();
  });

  it.each([
    ["começa e termina hoje", TODAY],
    ["começa no mês passado e termina hoje", "2026-11-01"],
  ])("término hoje é aceito: %s", async (_case, startsOn) => {
    renderCreate(draftFor({ endsOn: TODAY, startsOn }));

    submit();

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ endsOn: TODAY, startsOn })
      )
    );
    expect(screen.queryByText(ENDED)).toBeNull();
  });

  it("o erro que o campo já tem vem antes deste", () => {
    renderCreate(draftFor({ endsOn: YESTERDAY, startsOn: TODAY }));

    submit();

    expect(
      screen.getByText("O término não pode ser antes do início.")
    ).toBeTruthy();
    expect(screen.queryByText(ENDED)).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("aparece junto do erro de outro campo, e o foco vai ao período, que vem antes", async () => {
    renderCreate(
      draftFor({ endsOn: YESTERDAY, startsOn: "2026-12-01", target: "" })
    );

    submit();

    expect(screen.getByText(ENDED)).toBeTruthy();
    expect(
      screen.getByRole("textbox", TARGET_FIELD).getAttribute("aria-invalid")
    ).toBe("true");
    await periodFocused();
  });

  it("sai quando a pessoa escolhe outro período", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    renderCreate(draftFor({ endsOn: YESTERDAY, startsOn: "2026-12-01" }));
    submit();
    expect(screen.getByText(ENDED)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: PERIOD_BUTTON }));
    await user.click(
      await screen.findByRole("button", { name: "Este mês" }, SLOW_FIND)
    );

    await waitFor(() => expect(screen.queryByText(ENDED)).toBeNull());
  });
});
