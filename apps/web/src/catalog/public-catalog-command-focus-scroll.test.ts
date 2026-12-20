// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HIDE_ALL_ID,
  restoreCommandFocus,
  SHOW_ALL_ID,
} from "./public-catalog-command-focus";

function control(id: string, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.id = id;
  button.textContent = label;
  document.body.append(button);
  return button;
}

function title(): HTMLHeadingElement {
  const heading = document.createElement("h1");
  heading.tabIndex = -1;
  heading.textContent = "Catálogo público";
  document.body.append(heading);
  return heading;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("restoreCommandFocus devolve o foco sem rolar a página", () => {
  it("ao controle que a pessoa apertou", () => {
    const pressed = control("outro", "Salvar");
    const focus = vi.spyOn(pressed, "focus");

    restoreCommandFocus(pressed, title());

    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(pressed);
  });

  it("ao par do controle que ficou desligado: Mostrar todos passa a Tirar todos", () => {
    const pressed = control(SHOW_ALL_ID, "Mostrar todos");
    pressed.disabled = true;
    const pair = control(HIDE_ALL_ID, "Tirar todos");
    const focus = vi.spyOn(pair, "focus");

    restoreCommandFocus(pressed, title());

    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(pair);
  });

  it("ao título da tela quando o controle saiu da página", () => {
    const pressed = control("produto-1", "Caneca");
    const heading = title();
    const focus = vi.spyOn(heading, "focus");
    pressed.remove();

    restoreCommandFocus(pressed, heading);

    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(heading);
  });
});
