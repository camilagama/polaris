// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blankRule } from "./payment-profile-draft";
import { PaymentProfileForm } from "./payment-profile-form";

const noop = () => undefined;
const keepFocus = () => true;
const CANCEL = { name: "Cancelar" };
const DISCARD = { name: "Descartar" };
const KEEP_EDITING = { name: "Continuar editando" };
const QUESTION = "Descartar o que você preencheu?";
const PHONE_ORDER = /max-md:order-(\d)/;
const DESKTOP_ORDER = /(^|\s)(md:)?order-/;

function drawForm(
  dirty: boolean,
  onCancel: () => void,
  onDismiss: () => void = noop
) {
  render(
    <PaymentProfileForm
      confirmDuplicate={false}
      dirty={dirty}
      draft={{ name: "Maquininha", rules: [blankRule()] }}
      editingName={null}
      errors={{}}
      feedback={null}
      finalFocus={keepFocus}
      onAddRule={noop}
      onCancel={onCancel}
      onClosed={noop}
      onDismiss={onDismiss}
      online
      onNameChange={noop}
      onRemoveRule={noop}
      onSubmit={noop}
      onUpdateRule={noop}
      open
      pending={false}
    />
  );
}

afterEach(cleanup);

describe("Cancelar no formulário de forma de receber", () => {
  it("sem nada digitado fecha na hora, sem perguntar", () => {
    const onCancel = vi.fn();
    drawForm(false, onCancel);
    fireEvent.click(screen.getByRole("button", CANCEL));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(QUESTION)).toBeNull();
  });

  it("com algo digitado pergunta antes e não descarta ainda", () => {
    const onCancel = vi.fn();
    drawForm(true, onCancel);
    fireEvent.click(screen.getByRole("button", CANCEL));
    expect(screen.getByText(QUESTION)).toBeTruthy();
    expect(onCancel).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Criar forma de receber" })
    ).toBeNull();
  });

  it("Continuar editando volta ao formulário com o foco em Cancelar", async () => {
    const onCancel = vi.fn();
    drawForm(true, onCancel);
    fireEvent.click(screen.getByRole("button", CANCEL));
    fireEvent.click(screen.getByRole("button", KEEP_EDITING));
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Criar forma de receber" })
    ).toBeTruthy();
    expect(onCancel).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", CANCEL))
    );
  });

  it("Descartar fecha e joga fora o que foi digitado", () => {
    const onCancel = vi.fn();
    drawForm(true, onCancel);
    fireEvent.click(screen.getByRole("button", CANCEL));
    fireEvent.click(screen.getByRole("button", DISCARD));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("Esc com a pergunta aberta fecha só a pergunta, não o formulário", () => {
    const onDismiss = vi.fn();
    drawForm(true, noop, onDismiss);
    fireEvent.click(screen.getByRole("button", CANCEL));
    fireEvent.keyDown(document.activeElement ?? document.body, {
      code: "Escape",
      key: "Escape",
    });
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Criar forma de receber" })
    ).toBeTruthy();
  });

  it("no celular o rodapé invertido mostra a pergunta, Continuar editando e Descartar, de cima para baixo", () => {
    drawForm(true, noop);
    fireEvent.click(screen.getByRole("button", CANCEL));
    const orderOf = (element: HTMLElement) =>
      Number(PHONE_ORDER.exec(element.className)?.[1]);
    const question = screen.getByText(QUESTION);
    const keep = screen.getByRole("button", KEEP_EDITING);
    const discard = screen.getByRole("button", DISCARD);
    expect(question.parentElement?.className).toContain("flex-col-reverse");
    expect(orderOf(question)).toBeGreaterThan(orderOf(keep));
    expect(orderOf(keep)).toBeGreaterThan(orderOf(discard));
    expect(
      [question, keep, discard].map((element) =>
        DESKTOP_ORDER.test(element.className)
      )
    ).toEqual([false, false, false]);
  });
});
