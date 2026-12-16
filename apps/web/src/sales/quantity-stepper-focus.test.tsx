// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { QuantityStepper } from "./sale-fields";

const MIN = 1;
const MAX = 3;

function Harness({ start }: { start: number }) {
  const [value, setValue] = useState(String(start));
  const handleChange = useCallback((next: string) => setValue(next), []);
  const current = Number(value);
  return (
    <QuantityStepper
      error={undefined}
      id="qty"
      label="Quantidade"
      less={current > MIN ? String(current - 1) : null}
      more={current < MAX ? String(current + 1) : null}
      onChange={handleChange}
      value={value}
    />
  );
}

const less = () => screen.getByRole("button", { name: "Menos uma unidade" });
const more = () => screen.getByRole("button", { name: "Mais uma unidade" });
const field = () => screen.getByRole("textbox") as HTMLInputElement;

// The browser drops the focus from a control that becomes disabled; happy-dom does not, and its blur() ignores a disabled one.
const dropFocusIfDisabled = (button: HTMLElement) => {
  if (button instanceof HTMLButtonElement && button.disabled) {
    button.disabled = false;
    button.blur();
    button.disabled = true;
  }
};

afterEach(cleanup);

describe("os botões − e + de QuantityStepper ao chegar ao limite", () => {
  it("o − que leva a quantidade ao mínimo fica aria-disabled e mantém o foco; outro Enter não muda nada", async () => {
    const user = userEvent.setup();
    render(<Harness start={2} />);
    less().focus();
    await user.keyboard("{Enter}");
    dropFocusIfDisabled(less());
    expect(field().value).toBe("1");
    expect(less().getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(less());
    await user.keyboard("{Enter}");
    expect(field().value).toBe("1");
    expect(document.activeElement).toBe(less());
  });

  it("o + que leva a quantidade ao máximo fica aria-disabled e mantém o foco; outro Enter não muda nada", async () => {
    const user = userEvent.setup();
    render(<Harness start={2} />);
    more().focus();
    await user.keyboard("{Enter}");
    dropFocusIfDisabled(more());
    expect(field().value).toBe("3");
    expect(more().getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(more());
    await user.keyboard("{Enter}");
    expect(field().value).toBe("3");
    expect(document.activeElement).toBe(more());
  });

  it("o botão desligado segue na ordem do Tab e não é um botão desligado de verdade", async () => {
    const user = userEvent.setup();
    render(<Harness start={1} />);
    expect(less().hasAttribute("disabled")).toBe(false);
    expect(less().getAttribute("aria-disabled")).toBe("true");
    expect(more().hasAttribute("aria-disabled")).toBe(false);
    await user.tab();
    expect(document.activeElement).toBe(less());
    await user.tab();
    expect(document.activeElement).toBe(field());
  });
});
