// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LogoutDialog } from "./logout-dialog";
import type { BlockedWorkspace } from "./logout-guard";

const workspace: BlockedWorkspace = {
  attention: { items: [], waitingBehind: 0 },
  label: "Loja Centro",
  pending: 2,
  reason: "offline",
  sending: 0,
  total: 2,
};
const DISCARD_PHRASE = /Isto apaga 2 alterações/;

function openConfirmation() {
  const onDiscard = vi.fn();
  render(
    <LogoutDialog
      blocked={[workspace]}
      onCancel={vi.fn()}
      onDiscard={onDiscard}
      onRetry={vi.fn()}
    />
  );
  act(() => {
    screen.getByRole("button", { name: "Descartar e sair…" }).click();
  });
  return { onDiscard };
}

const confirmBox = () => screen.getByRole("group", { name: DISCARD_PHRASE });

function press(key: string) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key,
  });
  const stop = vi.spyOn(event, "stopPropagation");
  act(() => {
    confirmBox().dispatchEvent(event);
  });
  return { event, stop };
}

afterEach(() => {
  cleanup();
});

describe("Sair com trabalho não enviado: teclas na caixa do descarte", () => {
  it.each(["Enter", "Tab"])(
    "%s na caixa não é parado, não é cancelado e não fecha a pergunta",
    (key) => {
      const { onDiscard } = openConfirmation();

      const { event, stop } = press(key);

      expect(event.defaultPrevented).toBe(false);
      expect(stop).not.toHaveBeenCalled();
      expect(confirmBox()).toBeTruthy();
      expect(onDiscard).not.toHaveBeenCalled();
    }
  );
});
