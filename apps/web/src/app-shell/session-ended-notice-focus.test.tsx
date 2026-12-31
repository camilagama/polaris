// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UNSENT_INPUT_WARNING } from "../lib/session-ended-text";
import { markUnsentWork } from "../lib/unsent-work";
import { SessionEndedNotice } from "./session-ended-notice";

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../offline/runtime/session-over", () => ({
  leaveSessionOver: vi.fn(),
}));

const scrollIntoView = vi.fn();
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
const clearers: Array<() => void> = [];

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockReset();
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  for (const clear of clearers.splice(0)) {
    clear();
  }
  document.body.replaceChildren();
});

describe("SessionEndedNotice: o foco", () => {
  it("ao lado de outro erro, sem campo ativo, o aviso também vai ao centro e recebe o foco", () => {
    render(<SessionEndedNotice />);

    expect(document.activeElement).toBe(
      screen.getByRole("status", { name: "Sua sessão acabou" })
    );
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
  });

  it.each([
    ["de formulário num passo só com botões", "form", "button"],
    ["pequena com um campo desligado", "dialog", "input"],
  ])("atrás de uma janela %s, não rola nem pega o foco", (_, layout, tag) => {
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    dialog.dataset.layout = layout;
    const control = document.createElement(tag);
    control.setAttribute("disabled", "");
    dialog.append(control);
    document.body.append(dialog);

    render(<SessionEndedNotice alone />);

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it("atrás de uma confirmação pequena, sem campo, ainda vai ao centro e recebe o foco", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    dialog.dataset.layout = "dialog";
    dialog.append(document.createElement("button"));
    document.body.append(dialog);

    render(<SessionEndedNotice alone />);

    expect(document.activeElement).toBe(
      screen.getByRole("alert", { name: "Sua sessão acabou" })
    );
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
  });

  it("depois de aparecer, não puxa o foco de volta quando o aviso muda", () => {
    render(<SessionEndedNotice alone />);
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();

    act(() => {
      clearers.push(markUnsentWork("teste"));
    });

    expect(screen.getByText(UNSENT_INPUT_WARNING)).toBeTruthy();
    expect(document.activeElement).toBe(elsewhere);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  // o happy-dom foca qualquer elemento; o navegador só foca um div com tabindex, e -1 o deixa fora do Tab
  it("o aviso pode receber o foco sem virar uma parada do Tab", () => {
    render(<SessionEndedNotice alone />);

    expect(
      screen
        .getByRole("alert", { name: "Sua sessão acabou" })
        .getAttribute("tabindex")
    ).toBe("-1");
  });
});
