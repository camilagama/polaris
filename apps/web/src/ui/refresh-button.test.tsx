// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RefreshButton } from "./refresh-button";

const mounted: (() => void)[] = [];

function mount(element: ReactElement): HTMLButtonElement {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const button = host.querySelector("button");
  if (!button) {
    throw new Error("o botão Atualizar não foi desenhado");
  }
  return button;
}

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

function click(button: HTMLElement) {
  act(() => {
    button.click();
  });
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

describe("RefreshButton", () => {
  it("sem enfeite é um botão com a palavra Atualizar, sem nome extra nem aria-busy", () => {
    const button = mount(<RefreshButton />);
    expect(button.getAttribute("type")).toBe("button");
    expect(button.textContent).toBe("Atualizar");
    expect(button.hasAttribute("aria-label")).toBe(false);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(iconOf(button).getAttribute("aria-hidden")).toBe("true");
  });

  it("abaixo de 760 px a palavra fica só para o leitor de tela, a menos que traga fill", () => {
    const plain = mount(<RefreshButton />);
    expect(wordOf(plain).classList.contains("max-md:sr-only")).toBe(true);

    const filled = mount(<RefreshButton fill />);
    expect(wordOf(filled).classList.contains("max-md:sr-only")).toBe(false);
  });

  it("o objeto termina o nome acessível: Atualizar metas", () => {
    const button = mount(<RefreshButton object="metas" />);
    expect(button.getAttribute("aria-label")).toBe("Atualizar metas");
  });

  it("com a hora da leitura o botão vira a linha Atualizado às 09:00 e o nome diz a hora", () => {
    const timed = mount(<RefreshButton updated="às 09:00" />);
    expect(timed.textContent).toBe("Atualizado às 09:00");
    expect(timed.getAttribute("aria-label")).toBe(
      "Atualizar, atualizado às 09:00"
    );
    expect(wordOf(timed).classList.contains("max-md:sr-only")).toBe(false);

    const named = mount(<RefreshButton object="metas" updated="às 09:00" />);
    expect(named.getAttribute("aria-label")).toBe(
      "Atualizar metas, atualizado às 09:00"
    );
  });

  it("o texto visível está dentro do nome acessível (WCAG 2.5.3)", () => {
    for (const element of [
      <RefreshButton key="hora" updated="às 09:00" />,
      <RefreshButton key="objeto-hora" object="metas" updated="às 09:00" />,
      <RefreshButton key="objeto" object="metas" />,
    ]) {
      const button = mount(element);
      const visible = (button.textContent ?? "").toLowerCase();
      const name = (button.getAttribute("aria-label") ?? "").toLowerCase();
      expect(name).toContain(visible);
    }
  });

  it("ocupado põe aria-busy e gira o ícone só com movimento pleno; em repouso nenhum dos dois", () => {
    const busy = mount(<RefreshButton busy />);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(iconOf(busy).classList.contains("motion-full:animate-spin")).toBe(
      true
    );

    const idle = mount(<RefreshButton />);
    expect(idle.hasAttribute("aria-busy")).toBe(false);
    expect(iconOf(idle).classList.contains("motion-full:animate-spin")).toBe(
      false
    );
  });

  it("o clique chama onClick uma vez e desligado não chama", () => {
    const onClick = vi.fn();
    click(mount(<RefreshButton onClick={onClick} />));
    expect(onClick).toHaveBeenCalledTimes(1);

    const blocked = vi.fn();
    click(mount(<RefreshButton disabled onClick={blocked} />));
    expect(blocked).not.toHaveBeenCalled();
  });
});
