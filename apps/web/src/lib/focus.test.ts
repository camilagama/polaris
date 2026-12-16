// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusIsLost } from "./focus";

function mount<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {}
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  document.body.append(element);
  return element;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("tabindex");
  (document.activeElement as HTMLElement | null)?.blur();
  document.body.replaceChildren();
});

describe("focusIsLost", () => {
  it("nada com o foco: o foco está na página, perdido", () => {
    expect(document.activeElement).toBe(document.body);
    expect(focusIsLost()).toBe(true);
  });

  it("o elemento raiz da página com o foco conta como perdido", () => {
    const root = document.documentElement;
    root.tabIndex = -1;
    root.focus();
    expect(document.activeElement).toBe(root);
    expect(focusIsLost()).toBe(true);
  });

  it("o controle retirado da página: o foco se perdeu", () => {
    const button = mount("button");
    button.focus();
    expect(focusIsLost()).toBe(false);
    button.remove();
    expect(focusIsLost()).toBe(true);
  });

  it("um controle fora da página que ainda consta como ativo: o foco se perdeu", () => {
    const button = mount("button");
    button.remove();
    vi.spyOn(document, "activeElement", "get").mockReturnValue(button);
    expect(button.isConnected).toBe(false);
    expect(focusIsLost()).toBe(true);
  });

  it("o controle que ficou :disabled com o foco: o foco se perdeu", () => {
    const button = mount("button");
    button.focus();
    button.disabled = true;
    expect(document.activeElement).toBe(button);
    expect(focusIsLost()).toBe(true);
  });

  it("o controle com [data-disabled] e o foco: o foco se perdeu", () => {
    const button = mount("button", { "data-disabled": "" });
    button.focus();
    expect(document.activeElement).toBe(button);
    expect(focusIsLost()).toBe(true);
  });

  it("um campo em uso não conta como perdido", () => {
    const field = mount("input");
    field.focus();
    expect(document.activeElement).toBe(field);
    expect(focusIsLost()).toBe(false);
  });

  it("um botão só com aria-disabled mantém o foco", () => {
    const button = mount("button", { "aria-disabled": "true" });
    button.focus();
    expect(document.activeElement).toBe(button);
    expect(focusIsLost()).toBe(false);
  });
});
