// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLoadMoreFocus } from "./use-load-more-focus";

interface ListProps {
  disabled?: boolean;
  loading: boolean;
  rows: number;
}

const pageFocus = { onBlur: vi.fn(), onFocus: vi.fn() };

function List({ disabled = false, loading, rows }: ListProps) {
  const focus = useLoadMoreFocus({
    failed: false,
    loading,
    pageFocus,
    rowCount: rows,
    rowSelector: "[data-row]",
  });
  return (
    <div>
      <div ref={focus.root}>
        {Array.from({ length: rows }, (_, index) => (
          <div data-row key={index}>
            <button type="button">{`Linha ${index + 1}`}</button>
          </div>
        ))}
      </div>
      <button
        disabled={disabled}
        onBlur={focus.onBlur}
        onFocus={focus.onFocus}
        type="button"
      >
        Carregar mais
      </button>
    </div>
  );
}

function focusMoreButton() {
  const button = screen.getByRole("button", { name: "Carregar mais" });
  button.focus();
  fireEvent.focus(button);
  return button;
}

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  vi.clearAllMocks();
});

// happy-dom keeps `document.activeElement` on a button that was disabled, so the focus on the page body, which browsers
// give once the button turns `disabled`, is simulated with the getter.
describe("useLoadMoreFocus com o botão desligado e o foco no corpo da página", () => {
  it("o blur que chega ao botão desligado não solta o foco: a primeira linha nova o recebe", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    const button = focusMoreButton();
    rerender(<List disabled loading rows={2} />);
    expect((button as HTMLButtonElement).disabled).toBe(true);

    const active = vi
      .spyOn(document, "activeElement", "get")
      .mockReturnValue(document.body);
    fireEvent.blur(button);
    expect(pageFocus.onBlur).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.body);
    active.mockRestore();

    rerender(<List loading={false} rows={4} />);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Linha 3" })
    );
  });
});
