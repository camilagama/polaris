// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PasswordInput, useReveal } from "./entry-ui";
import { HIDE_PASSWORD, SHOW_PASSWORD } from "./password-texts";

function PasswordField() {
  const [visible, toggle] = useReveal();
  return (
    <PasswordInput
      autoComplete="current-password"
      error={null}
      id="senha"
      label="Senha"
      name="password"
      onChange={vi.fn()}
      onToggle={toggle}
      value="Atual123!"
      visible={visible}
    />
  );
}

afterEach(() => {
  cleanup();
});

describe("o texto à vista no botão da senha", () => {
  it("com a senha escondida é Mostrar", () => {
    render(<PasswordField />);
    expect(screen.getByRole("button").textContent).toBe(SHOW_PASSWORD);
  });

  it("é Ocultar com a senha à vista e volta a Mostrar quando ela é escondida de novo", () => {
    render(<PasswordField />);
    const toggle = screen.getByRole("button");

    fireEvent.click(toggle);
    expect(toggle.textContent).toBe(HIDE_PASSWORD);

    fireEvent.click(toggle);
    expect(toggle.textContent).toBe(SHOW_PASSWORD);
  });
});
