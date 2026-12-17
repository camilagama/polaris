// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLoadMoreFocus } from "./use-load-more-focus";

interface ListProps {
  disabled?: boolean;
  failed?: boolean;
  loading: boolean;
  rows: number;
}

const pageFocus = { onBlur: vi.fn(), onFocus: vi.fn() };

function List({ disabled = false, failed = false, loading, rows }: ListProps) {
  const focus = useLoadMoreFocus({
    failed,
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
  cleanup();
  vi.clearAllMocks();
});

describe("useLoadMoreFocus com troca de aba durante a leitura", () => {
  it("leva o foco à primeira linha nova quando o blur chega com o botão ainda em activeElement", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    const button = focusMoreButton();
    rerender(<List loading rows={2} />);
    fireEvent.blur(button);
    expect(pageFocus.onBlur).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button);
    rerender(<List loading={false} rows={4} />);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Linha 3" })
    );
  });

  it("deixa o foco no campo para onde a pessoa foi durante a leitura", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    const button = focusMoreButton();
    rerender(<List loading rows={2} />);
    const field = screen.getByRole("textbox", { name: "Filtro" });
    field.focus();
    fireEvent.blur(button);
    expect(document.activeElement).toBe(field);
    rerender(<List loading={false} rows={4} />);
    expect(document.activeElement).toBe(field);
  });

  it("mantém o comportamento de hoje com o botão disabled e o foco nele", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    const button = focusMoreButton();
    rerender(<List disabled loading rows={2} />);
    fireEvent.blur(button);
    rerender(<List loading={false} rows={4} />);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Linha 3" })
    );
  });

  it("deixa o foco no botão quando a leitura falha e a próxima boa leva à primeira linha nova", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    const button = focusMoreButton();
    rerender(<List loading rows={2} />);
    fireEvent.blur(button);
    rerender(<List failed loading={false} rows={2} />);
    expect(document.activeElement).toBe(button);
    rerender(<List loading rows={2} />);
    rerender(<List loading={false} rows={4} />);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Linha 3" })
    );
  });
});
