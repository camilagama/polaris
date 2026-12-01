// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RefreshButton } from "./refresh-button";

afterEach(cleanup);

function iconOf(button: HTMLElement): Element {
  const icon = button.querySelector("svg");
  if (!icon) {
    throw new Error("o botão Atualizar perdeu o ícone");
  }
  return icon;
}

function wordOf(button: HTMLElement): Element {
  const word = button.querySelector("span");
  if (!word) {
    throw new Error("o botão Atualizar perdeu a palavra");
  }
  return word;
}

describe("RefreshButton", () => {
  it("sem enfeite é um botão com a palavra Atualizar, sem nome extra nem aria-busy", () => {
    render(<RefreshButton />);
    const button = screen.getByRole("button");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.textContent).toBe("Atualizar");
    expect(button.hasAttribute("aria-label")).toBe(false);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(iconOf(button).getAttribute("aria-hidden")).toBe("true");
  });

  it("abaixo de 760 px a palavra fica só para o leitor de tela, a menos que traga fill", () => {
    const { unmount } = render(<RefreshButton />);
    expect(
      wordOf(screen.getByRole("button")).classList.contains("max-md:sr-only")
    ).toBe(true);
    unmount();

    render(<RefreshButton fill />);
    expect(
      wordOf(screen.getByRole("button")).classList.contains("max-md:sr-only")
    ).toBe(false);
  });

  it("o objeto termina o nome acessível: Atualizar metas", () => {
    render(<RefreshButton object="metas" />);
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe(
      "Atualizar metas"
    );
  });

  it("com a hora da leitura o botão vira a linha Atualizado às 09:00 e o nome diz a hora", () => {
    const { unmount } = render(<RefreshButton updated="às 09:00" />);
    const button = screen.getByRole("button");
    expect(button.textContent).toBe("Atualizado às 09:00");
    expect(button.getAttribute("aria-label")).toBe(
      "Atualizar, atualizado às 09:00"
    );
    expect(wordOf(button).classList.contains("max-md:sr-only")).toBe(false);
    unmount();

    render(<RefreshButton object="metas" updated="às 09:00" />);
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe(
      "Atualizar metas, atualizado às 09:00"
    );
  });

  it("o texto visível está dentro do nome acessível (WCAG 2.5.3)", () => {
    for (const props of [
      { updated: "às 09:00" },
      { object: "metas", updated: "às 09:00" },
      { object: "metas" },
    ]) {
      const { unmount } = render(<RefreshButton {...props} />);
      const button = screen.getByRole("button");
      const visible = (button.textContent ?? "").toLowerCase();
      const name = (button.getAttribute("aria-label") ?? "").toLowerCase();
      expect(name).toContain(visible);
      unmount();
    }
  });

  it("ocupado põe aria-busy e gira o ícone só com movimento pleno; em repouso nenhum dos dois", () => {
    const { unmount } = render(<RefreshButton busy />);
    const busy = screen.getByRole("button");
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(iconOf(busy).classList.contains("motion-full:animate-spin")).toBe(
      true
    );
    unmount();

    render(<RefreshButton />);
    const idle = screen.getByRole("button");
    expect(idle.hasAttribute("aria-busy")).toBe(false);
    expect(iconOf(idle).classList.contains("motion-full:animate-spin")).toBe(
      false
    );
  });

  it("o clique chama onClick uma vez e desligado não chama", () => {
    const onClick = vi.fn();
    const { unmount } = render(<RefreshButton onClick={onClick} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
    unmount();

    const blocked = vi.fn();
    render(<RefreshButton disabled onClick={blocked} />);
    fireEvent.click(screen.getByRole("button"));
    expect(blocked).not.toHaveBeenCalled();
  });
});
