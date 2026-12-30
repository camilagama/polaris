// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RowOpenButton } from "./screen-parts";

const onOpen = vi.fn();

const row = (locked: boolean) => (
  <RowOpenButton locked={locked} onOpen={onOpen}>
    Editar Camiseta
  </RowOpenButton>
);

const openRow = () =>
  fireEvent.click(screen.getByRole("button", { name: "Editar Camiseta" }));

afterEach(() => {
  cleanup();
  onOpen.mockReset();
});

describe("a linha que abre o item, travada", () => {
  it("o toque não abre", () => {
    render(row(true));

    openRow();

    expect(onOpen).not.toHaveBeenCalled();
  });

  it("travada com a linha já na tela (a conexão caiu), o toque deixa de abrir", () => {
    const { rerender } = render(row(false));

    rerender(row(true));
    openRow();

    expect(onOpen).not.toHaveBeenCalled();
  });

  it("destravada com a linha já na tela (a conexão voltou), o toque volta a abrir", () => {
    const { rerender } = render(row(true));

    rerender(row(false));
    openRow();

    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
