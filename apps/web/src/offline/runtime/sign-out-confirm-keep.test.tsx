// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LogoutDialog } from "../logout-dialog";
import type { BlockedWorkspace } from "../logout-guard";

const workspace: BlockedWorkspace = {
  attention: { items: [], waitingBehind: 0 },
  label: "Loja Centro",
  pending: 2,
  reason: "offline",
  sending: 0,
  total: 2,
};
const DISCARD_PHRASE = /Isto apaga 2 alterações/;

function panel(busy = false, onDiscard = vi.fn()) {
  const element = (isBusy: boolean) => (
    <LogoutDialog
      blocked={[workspace]}
      busy={isBusy}
      onCancel={vi.fn()}
      onDiscard={onDiscard}
      onRetry={vi.fn()}
    />
  );
  const view = render(element(busy));
  return {
    onDiscard,
    setBusy: (isBusy: boolean) => view.rerender(element(isBusy)),
  };
}

const button = (name: string) => screen.getByRole("button", { name });
const confirmBox = () => screen.getByRole("group", { name: DISCARD_PHRASE });
const hasConfirmBox = () =>
  screen.queryByRole("group", { name: DISCARD_PHRASE }) !== null;

function openConfirmation(busy = false) {
  const view = panel(busy);
  const ask = button("Descartar e sair…");
  act(() => {
    ask.focus();
    ask.click();
  });
  return { ...view, ask };
}

function pressEscape(target: Element) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key: "Escape",
  });
  const stop = vi.spyOn(event, "stopPropagation");
  act(() => {
    target.dispatchEvent(event);
  });
  return { event, stop };
}

afterEach(() => {
  cleanup();
});

describe("Sair com trabalho não enviado: a confirmação do descarte", () => {
  it("Voltar vem antes de Descartar e sair na ordem da página", () => {
    openConfirmation();
    const names = within(confirmBox())
      .getAllByRole("button")
      .map((item) => item.textContent);
    expect(names).toEqual(["Voltar", "Descartar e sair"]);
  });

  it("o foco entra na caixa e Enter ali não descarta", () => {
    const { onDiscard } = openConfirmation();
    expect(document.activeElement).toBe(confirmBox());
    fireEvent.keyDown(confirmBox(), { key: "Enter" });
    fireEvent.keyUp(confirmBox(), { key: "Enter" });
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it("Esc na caixa fecha a pergunta, não descarta e devolve o foco a Descartar e sair…", () => {
    const { onDiscard, ask } = openConfirmation();
    expect(hasConfirmBox()).toBe(true);

    const { event, stop } = pressEscape(confirmBox());

    expect(hasConfirmBox()).toBe(false);
    expect(onDiscard).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button("Descartar e sair…"));
    expect(button("Descartar e sair…")).not.toBe(ask);
    expect(event.defaultPrevented).toBe(true);
    expect(stop).toHaveBeenCalled();
  });

  it("Esc com o foco em Voltar também fecha a pergunta", () => {
    openConfirmation();
    const keep = button("Voltar");
    act(() => {
      keep.focus();
    });
    pressEscape(keep);

    expect(hasConfirmBox()).toBe(false);
    expect(document.activeElement).toBe(button("Descartar e sair…"));
  });

  it("com a saída em curso, Esc não fecha a pergunta nem descarta", () => {
    const { onDiscard, setBusy } = openConfirmation();
    setBusy(true);
    expect(hasConfirmBox()).toBe(true);

    const { event, stop } = pressEscape(confirmBox());

    expect(hasConfirmBox()).toBe(true);
    expect(onDiscard).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
    expect(stop).toHaveBeenCalled();
  });
});
