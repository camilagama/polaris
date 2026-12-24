import type { Dom } from "./dom";
import { buttonRow } from "./effect-lines";
import { createNotice, type Notice } from "./notice";

export const RELOAD_CASE = "Recarregar o atendimento";

/**
 * "Recarregar o atendimento" next to a refusal that says the case is no longer what the screen shows. Touching it
 * only reads the case again (`reload`); while a command is in flight (`busy`) or a read it started has not answered,
 * it does nothing.
 */
export function reloadButton(
  dom: Dom,
  reload: () => Promise<boolean>,
  busy: () => boolean
): HTMLButtonElement {
  const button = dom.el(
    "button",
    { class: "secondary", type: "button" },
    RELOAD_CASE
  );
  let reading = false;
  button.addEventListener("click", async () => {
    if (reading || busy()) {
      return;
    }
    reading = true;
    button.setAttribute("aria-disabled", "true");
    try {
      await reload();
    } finally {
      reading = false;
      button.setAttribute("aria-disabled", "false");
    }
  });
  return button;
}

export interface ReloadNotice {
  /** The notice and, below it, the button while a refusal offers it. */
  element: HTMLElement;
  /** Any line said here takes the button away; `offer` is the only way to bring it. */
  notice: Notice;
  /** Says a refusal as an alert, with the button beside it. */
  offer: (text: string) => void;
}

export function reloadNotice(
  dom: Dom,
  reload: () => Promise<boolean>,
  busy: () => boolean
): ReloadNotice {
  const inner = createNotice(dom);
  const slot = dom.el("div");
  const away = () => dom.fill(slot);
  const notice: Notice = {
    alert: (text) => {
      away();
      inner.alert(text);
    },
    clear: () => {
      away();
      inner.clear();
    },
    element: inner.element,
    readFailed: (text) => {
      away();
      inner.readFailed(text);
    },
    status: (text) => {
      away();
      inner.status(text);
    },
    success: (text) => {
      away();
      inner.success(text);
    },
  };
  return {
    element: dom.el("div", {}, inner.element, slot),
    notice,
    offer: (text) => {
      notice.alert(text);
      dom.fill(slot, buttonRow(dom, reloadButton(dom, reload, busy)));
    },
  };
}
