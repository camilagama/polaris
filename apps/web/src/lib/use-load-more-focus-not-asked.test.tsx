// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useLoadMoreFocus } from "./use-load-more-focus";

interface ListProps {
  loading: boolean;
  rows: number;
}

function List({ loading, rows }: ListProps) {
  const focus = useLoadMoreFocus({
    failed: false,
    loading,
    pageFocus: undefined,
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
      <button onBlur={focus.onBlur} onFocus={focus.onFocus} type="button">
        Carregar mais
      </button>
    </div>
  );
}

const filter = () => screen.getByRole("textbox", { name: "Filtro" });

afterEach(cleanup);

describe("useLoadMoreFocus só mexe no foco de quem apertou Carregar mais", () => {
  it("a lista que chega com mais linhas depois de uma busca não tira o foco do campo", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    filter().focus();

    rerender(<List loading rows={2} />);
    rerender(<List loading={false} rows={4} />);

    expect(document.activeElement).toBe(filter());
  });

  it("a lista que chega sem a pessoa ter focado nada não leva o foco a uma linha", () => {
    const { rerender } = render(<List loading={false} rows={2} />);

    rerender(<List loading rows={2} />);
    rerender(<List loading={false} rows={4} />);

    expect(document.activeElement).toBe(document.body);
  });

  it("depois de levar o foco à primeira linha nova, uma leitura seguinte não o leva de novo", () => {
    const { rerender } = render(<List loading={false} rows={2} />);
    const more = screen.getByRole("button", { name: "Carregar mais" });
    more.focus();
    fireEvent.focus(more);
    rerender(<List loading rows={2} />);
    rerender(<List loading={false} rows={4} />);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Linha 3" })
    );

    filter().focus();
    rerender(<List loading rows={4} />);
    rerender(<List loading={false} rows={6} />);

    expect(document.activeElement).toBe(filter());
  });
});
