// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SaleCount } from "./sale-count-text";
import { SaleDraftBar } from "./sale-draft-bar";

const CLEAR = { name: "Limpar venda" };
const onClear = vi.fn();

const renderBar = (count: SaleCount) =>
  render(
    <SaleDraftBar
      canClear
      count={count}
      newDayNotice={null}
      notice={null}
      onClear={onClear}
      open
    />
  );

async function ask(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", CLEAR));
  return screen.findByRole("dialog");
}

const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

beforeEach(() => {
  window.localStorage.clear();
  onClear.mockReset();
});

afterEach(cleanup);

describe("a pergunta de Limpar venda", () => {
  it("Cancelar fecha a pergunta e a venda fica", async () => {
    const user = userEvent.setup();
    renderBar({ lines: 1, units: 2 });
    const dialog = await ask(user);

    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    await closed();
    expect(onClear).not.toHaveBeenCalled();
  });

  it("Esc fecha a pergunta e a venda fica", async () => {
    const user = userEvent.setup();
    renderBar({ lines: 1, units: 2 });
    await ask(user);

    await user.keyboard("{Escape}");

    await closed();
    expect(onClear).not.toHaveBeenCalled();
  });

  it("pergunta antes de tirar a linha com produto escolhido e quantidade em branco", async () => {
    const user = userEvent.setup();
    renderBar({ lines: 1, units: 0 });

    const dialog = await ask(user);

    expect(dialog.textContent).toContain(
      "Isso tira da venda 1 linha e 0 unidades."
    );
    expect(onClear).not.toHaveBeenCalled();
  });
});

describe("a venda que voltou e começou em outro dia", () => {
  it("anuncia o aviso da venda que voltou e o do dia novo juntos", () => {
    const newDay =
      "Esta venda começou ontem. Ela será registrada com a data de hoje.";
    const { container } = render(
      <SaleDraftBar
        canClear
        count={{ lines: 1, units: 1 }}
        newDayNotice={newDay}
        notice="Uma linha saiu da venda."
        onClear={onClear}
        open
      />
    );

    const region = container.querySelector('[aria-live="polite"]');

    expect(region?.textContent).toContain("Uma linha saiu da venda.");
    expect(region?.textContent).toContain(newDay);
  });
});
