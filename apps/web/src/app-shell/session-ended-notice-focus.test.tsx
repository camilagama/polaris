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
