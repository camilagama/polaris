// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FilterBar } from "@/ui/filter-bar";

const FIELDS = [{ id: "cliente", label: "Cliente", type: "text" as const }];
const noop = () => undefined;

const bar = (disabled: boolean) => (
  <FilterBar
    disabled={disabled}
    disabledReasonId="why"
    fields={FIELDS}
    label="Filtrar vendas"
    onChange={noop}
    value={[]}
  />
);

afterEach(cleanup);

describe("Filtrar desligado (aria-disabled)", () => {
  it("o menu que já estava aberto continua fechando quando o botão passa a desligado", async () => {
    const { rerender } = render(bar(false));
    const trigger = screen.getByRole("button", { name: "Filtrar" });
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.mouseDown(trigger, { button: 0 });
    fireEvent.click(trigger);
    await screen.findByRole("menu");
    rerender(bar(true));
    expect(trigger.getAttribute("aria-disabled")).toBe("true");
    expect(trigger.getAttribute("aria-describedby")).toBe("why");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
});
