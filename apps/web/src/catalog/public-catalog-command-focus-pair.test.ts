// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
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

describe("restoreCommandFocus escolhe entre o controle apertado e o par", () => {
  it("fica no controle apertado quando ele e o par estão ligados", () => {
    const pair = control(HIDE_ALL_ID, "Tirar todos");
    const pressed = control(SHOW_ALL_ID, "Mostrar todos");

    restoreCommandFocus(pressed, title());

    expect(document.activeElement).toBe(pressed);
    expect(document.activeElement).not.toBe(pair);
  });

  it("passa ao par quando o controle apertado está só com data-disabled", () => {
    const pressed = control(SHOW_ALL_ID, "Mostrar todos");
    pressed.setAttribute("data-disabled", "");
    const pair = control(HIDE_ALL_ID, "Tirar todos");

    restoreCommandFocus(pressed, title());

    expect(document.activeElement).toBe(pair);
  });

  it("sem controle apertado (clique que não deu foco) não mexe no foco nem quebra", () => {
    const heading = title();
    control(SHOW_ALL_ID, "Mostrar todos");

    expect(() => restoreCommandFocus(null, heading)).not.toThrow();
    expect(document.activeElement).toBe(document.body);
  });
});
