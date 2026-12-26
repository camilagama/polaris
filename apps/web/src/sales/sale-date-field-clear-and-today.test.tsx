// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateField } from "./sale-fields";

// The first opening of the calendar loads its chunk, slow on a busy machine.
const SLOW_FIND = { timeout: 10_000 };
const LONG_JOURNEY = { timeout: 30_000 };

function EndDate({ disabled = false }: { disabled?: boolean }) {
  const [value, setValue] = useState("2026-12-10");
  return (
    <DateField
      clearLabel="Limpar data de término"
      disabled={disabled}
      id="ends"
      label="Termina em"
      onChange={setValue}
      optional
      today="2026-12-01"
      value={value}
    />
  );
}

const clearButton = () =>
  screen.getByRole("button", { name: "Limpar data de término" });
const dateButton = (text: string) =>
  screen.getByRole("button", { name: `Termina em, ${text}` });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Limpar de uma data opcional", LONG_JOURNEY, () => {
  it("esvazia a data e deixa o foco no campo que foi limpo", async () => {
    const user = userEvent.setup();
    render(<EndDate />);
    await user.click(clearButton());
    expect(document.activeElement).toBe(dateButton("Escolher data"));
    expect(
      screen.queryByRole("button", { name: "Limpar data de término" })
    ).toBeNull();
  });

  it("com o formulário salvando, fica travado e a data continua", async () => {
    const user = userEvent.setup();
    render(<EndDate disabled />);
    expect((clearButton() as HTMLButtonElement).disabled).toBe(true);
    await user.click(clearButton());
    expect(dateButton("10/12/2026")).toBeTruthy();
  });
});

describe("Hoje numa data com o dia da loja", LONG_JOURNEY, () => {
  it("com o aparelho já no dia seguinte, escolhe o dia da loja", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 3, 12), toFake: ["Date"] });
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DateField
        disabledReason="Só até hoje"
        id="occurred"
        label="Data"
        max="2026-11-02"
        onChange={onChange}
        today="2026-11-02"
        value=""
      />
    );
    await user.click(
      screen.getByRole("button", { name: "Data, Escolher data" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Hoje" }, SLOW_FIND)
    );
    expect(onChange.mock.calls).toEqual([["2026-11-02"]]);
  });
});
