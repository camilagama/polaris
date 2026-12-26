// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, type FormEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChallengeArea, EntryScreen, SubmitButton } from "./entry-ui";
import type { Challenge } from "./turnstile";

afterEach(() => {
  cleanup();
});

const challengeIn = (state: Challenge["state"]): Challenge => ({
  containerRef: { current: null },
  getToken: () => Promise.resolve(null),
  retry: () => undefined,
  state,
});

describe("o título que recebe o foco", () => {
  it("pode ser focado no navegador: leva tabindex -1", () => {
    render(
      <EntryScreen title="Criar conta" titleRef={createRef()}>
        <p>corpo</p>
      </EntryScreen>
    );
    expect(screen.getByRole("heading").getAttribute("tabindex")).toBe("-1");
  });
});

describe("o aviso de desafio bloqueado", () => {
  it("chega sem tirar o foco do campo em que a pessoa está", () => {
    const area = (state: Challenge["state"]) => (
      <form>
        <input aria-label="Campo" />
        <ChallengeArea alertId="alerta" challenge={challengeIn(state)} />
      </form>
    );
    const view = render(area("loading"));
    const field = screen.getByLabelText("Campo");
    field.focus();
    view.rerender(area("blocked"));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(document.activeElement).toBe(field);
  });
});

describe("o botão do formulário", () => {
  function submitting(props: { challenge?: Challenge; offBy?: string }) {
    const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <SubmitButton pending={false} pendingText="Enviando…" {...props}>
          Enviar
        </SubmitButton>
      </form>
    );
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    return onSubmit;
  }

  it("ligado, o toque envia o formulário", () => {
    expect(submitting({})).toHaveBeenCalledTimes(1);
  });

  it("desligado por uma pausa, o toque não envia", () => {
    expect(submitting({ offBy: "pausa" })).not.toHaveBeenCalled();
  });

  it("desligado pelo desafio bloqueado, o toque não envia", () => {
    expect(
      submitting({ challenge: challengeIn("blocked") })
    ).not.toHaveBeenCalled();
  });

  it("com algo por preencher, fica aria-disabled e aponta para o que falta, mas ainda recebe o foco", () => {
    render(
      <SubmitButton heldBy="regras" pending={false} pendingText="Enviando…">
        Enviar
      </SubmitButton>
    );
    const button = screen.getByRole<HTMLButtonElement>("button");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe("regras");
    expect(button.disabled).toBe(false);
    button.focus();
    expect(document.activeElement).toBe(button);
  });
});
