// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductMediaFilePicker } from "./product-media-file-picker";

const NO_OP = () => undefined;

function picker(fileName: string | null) {
  return (
    <ProductMediaFilePicker
      buttonRef={null}
      disabled={false}
      fileName={fileName}
      inputRef={null}
      onChange={NO_OP}
    />
  );
}

afterEach(cleanup);

describe("o botão Escolher imagem", () => {
  it("abre a escolha do arquivo", () => {
    render(picker(null));
    const opened = vi.fn();
    document
      .querySelector('input[type="file"]')
      ?.addEventListener("click", opened);

    fireEvent.click(screen.getByRole("button", { name: "Escolher imagem" }));

    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("anuncia o nome do arquivo quando ele muda", () => {
    const { rerender } = render(picker(null));
    const announced = screen.getByRole("status");
    expect(announced.textContent).toBe("Nenhuma imagem escolhida");

    rerender(picker("camiseta.jpg"));

    expect(announced.textContent).toBe("camiseta.jpg");
    expect(screen.getByRole("status")).toBe(announced);
  });
});
