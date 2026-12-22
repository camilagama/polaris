// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLoadMoreFocus } from "./use-load-more-focus";

interface ListProps {
  disabled?: boolean;
  newRowsDisabled?: boolean;
  loading: boolean;
  pageFocus?: { onBlur: () => void; onFocus: () => void };
  rows: number;
}

function List({
  disabled = false,
  newRowsDisabled = false,
  loading,
  pageFocus,
  rows,
}: ListProps) {
  const focus = useLoadMoreFocus({
    failed: false,
    loading,
    pageFocus,
    rowCount: rows,
    rowSelector: "[data-row]",
  });
  return (
    <div>
      <input aria-label="Filtro" />
      <div ref={focus.root}>
        {Array.from({ length: rows }, (_, index) => (
          <div data-row key={index}>
            <button disabled={newRowsDisabled && index >= 2} type="button">
              {`Ação A${index + 1}`}
            </button>
            <button type="button">{`Ação B${index + 1}`}</button>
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

function focusMore() {
  const button = screen.getByRole("button", { name: "Carregar mais" });
  button.focus();
  fireEvent.focus(button);
  return button;
}

afterEach(() => {
  cleanup();
  (document.activeElement as HTMLElement | null)?.blur();
});

describe("useLoadMoreFocus: o que a pessoa vê quando o foco anda", () => {
  it("a primeira linha nova que tem um botão desligado primeiro leva o foco ao primeiro controle que o aceita", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    focusMore();
    rerender(<List newRowsDisabled loading rows={2} />);
    rerender(<List newRowsDisabled loading={false} rows={4} />);

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Ação B3" })
    );
  });

  it("linhas que mudam sem leitura nenhuma não tiram o foco do botão Carregar mais", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    const more = focusMore();

    rerender(<List loading={false} rows={3} />);

    expect(document.activeElement).toBe(more);
  });

  it("o foco no botão é repassado ao gancho do título da página", () => {
    const pageFocus = { onBlur: vi.fn(), onFocus: vi.fn() };
    render(<List loading={false} pageFocus={pageFocus} rows={2} />);

    focusMore();

    expect(pageFocus.onFocus).toHaveBeenCalled();
  });

  it("o foco levado à linha nova com o botão desligado não volta numa leitura seguinte iniciada por outro caminho", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    focusMore();
    rerender(<List disabled loading rows={2} />);
    rerender(<List disabled loading={false} rows={4} />);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Ação A3" })
    );

    rerender(<List loading={false} rows={4} />);
    rerender(<List loading rows={4} />);
    rerender(<List loading={false} rows={6} />);

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Ação A3" })
    );
  });
});
