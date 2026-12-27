// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NewPasswordField } from "./new-password-field";
import {
  NEW_PASSWORD_LABEL,
  PASSWORD_REQUIREMENT_TEXTS,
  PASSWORD_REQUIREMENTS_LABEL,
  PASSWORD_STRENGTH_TEXTS,
  REQUIREMENT_MET,
  REQUIREMENT_UNMET,
  SHOW_PASSWORD_LABEL,
} from "./password-texts";

const noop = () => undefined;

function renderField(value: string, flagged = false) {
  return render(
    <NewPasswordField
      error={null}
      flagged={flagged}
      id="nova"
      label={NEW_PASSWORD_LABEL}
      name="new-password"
      onChange={noop}
      onToggle={noop}
      value={value}
      visible={false}
    />
  );
}

const input = () => screen.getByLabelText<HTMLInputElement>(NEW_PASSWORD_LABEL);

function rule(text: string): HTMLElement {
  const list = screen.getByRole("list", { name: PASSWORD_REQUIREMENTS_LABEL });
  const found = [...list.querySelectorAll("li")].find((item) =>
    item.textContent?.startsWith(text)
  );
  if (!found) {
    throw new Error(`sem a regra ${text}`);
  }
  return found;
}

const litBars = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-slot="password-meter"] > span')].filter(
    (bar) => !bar.classList.contains("bg-input")
  ).length;

afterEach(() => {
  cleanup();
});

describe("a força da senha enquanto a pessoa digita", () => {
  it.each([
    ["", 0, PASSWORD_STRENGTH_TEXTS[0]],
    ["a", 1, PASSWORD_STRENGTH_TEXTS[1]],
    ["Abc", 2, PASSWORD_STRENGTH_TEXTS[2]],
    ["Abcdefg1", 3, PASSWORD_STRENGTH_TEXTS[3]],
    ["Abcdefg1!", 4, PASSWORD_STRENGTH_TEXTS[4]],
  ])("com %j acende %i barras e anuncia %s", (value, bars, level) => {
    const { container } = renderField(value);

    expect(litBars(container)).toBe(bars);
    expect(screen.getByText(level).getAttribute("aria-live")).toBe("polite");
  });
});

describe("as regras da senha enquanto a pessoa digita", () => {
  it("cada uma é lida como atendida ou não pelo que foi digitado", () => {
    renderField("abcdefgh");

    for (const met of [
      PASSWORD_REQUIREMENT_TEXTS.length,
      PASSWORD_REQUIREMENT_TEXTS.lowercase,
    ]) {
      expect(rule(met).textContent).toBe(`${met}, ${REQUIREMENT_MET}`);
    }
    for (const unmet of [
      PASSWORD_REQUIREMENT_TEXTS.number,
      PASSWORD_REQUIREMENT_TEXTS.uppercase,
    ]) {
      expect(rule(unmet).textContent).toBe(`${unmet}, ${REQUIREMENT_UNMET}`);
    }
  });

  it("depois do envio só a regra que falta fica vermelha", () => {
    renderField("abcdefg1", true);

    const list = screen.getByRole("list", {
      name: PASSWORD_REQUIREMENTS_LABEL,
    });
    const red = [...list.querySelectorAll("li.text-destructive")];
    expect(red).toEqual([rule(PASSWORD_REQUIREMENT_TEXTS.uppercase)]);
  });

  it("antes de qualquer envio o campo não é anunciado como inválido", () => {
    renderField("abc");

    expect(input().getAttribute("aria-invalid")).toBeNull();
  });
});

describe("o campo de senha nova no teclado e no gerenciador de senhas", () => {
  it.each([
    ["autocomplete", "new-password"],
    ["autocapitalize", "none"],
    ["autocorrect", "off"],
    ["spellcheck", "false"],
  ])("leva %s=%s", (attribute, value) => {
    renderField("");

    expect(input().getAttribute(attribute)).toBe(value);
  });

  it("o botão de mostrar diz ao leitor de tela qual campo ele controla", () => {
    renderField("");

    const controlled = screen
      .getByRole("button", { name: SHOW_PASSWORD_LABEL })
      .getAttribute("aria-controls");
    expect(document.getElementById(controlled ?? "")).toBe(input());
  });
});
