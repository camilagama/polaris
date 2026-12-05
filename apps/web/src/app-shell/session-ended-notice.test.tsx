// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SESSION_ENDED_HINT,
  SESSION_ENDED_TITLE,
  SIGN_IN_AGAIN_BUTTON,
  SIGN_IN_AGAIN_OPENING,
  UNSENT_INPUT_WARNING,
} from "../lib/session-ended-text";
import { markUnsentWork } from "../lib/unsent-work";
import { SessionEndedNotice } from "./session-ended-notice";

const mocks = vi.hoisted(() => ({
  leaveSessionOver: vi.fn(),
  runtime: { marca: "runtime-do-teste" },
}));

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => mocks.runtime,
}));
vi.mock("../offline/runtime/session-over", () => ({
  leaveSessionOver: mocks.leaveSessionOver,
}));

const scrollIntoView = vi.fn();
const clearers: Array<() => void> = [];

function markUnsent(): void {
  act(() => {
    clearers.push(markUnsentWork("teste"));
  });
}

function noticeElement(): HTMLElement {
  const notice = document.querySelector<HTMLElement>(
    "[data-notice='session-ended']"
  );
  if (!notice) {
    throw new Error("o aviso não foi montado");
  }
  return notice;
}

function appendActive(build: () => HTMLElement): HTMLElement {
  const field = build();
  document.body.append(field);
  const target = field.querySelector<HTMLElement>("[data-target]") ?? field;
  target.focus();
  return target;
}

function editable(): HTMLElement {
  const box = document.createElement("div");
  box.setAttribute("contenteditable", "true");
  box.tabIndex = 0;
  return box;
}

function insideEditable(): HTMLElement {
  const box = editable();
  const child = document.createElement("span");
  child.setAttribute("data-target", "");
  child.tabIndex = 0;
  box.append(child);
  return box;
}

const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  window.history.replaceState({}, "", "/products?aba=categorias");
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  for (const clear of clearers.splice(0)) {
    clear();
  }
  document.body.replaceChildren();
  vi.clearAllMocks();
});

describe("SessionEndedNotice", () => {
  describe("o papel", () => {
    it("sozinho é um alerta; ao lado de uma tela que já mostra o erro é um aviso de status", () => {
      const { unmount } = render(<SessionEndedNotice alone />);
      const alert = screen.getByRole("alert", { name: "Sua sessão acabou" });
      expect(alert.textContent).toContain(SESSION_ENDED_TITLE);
      expect(
        screen.getByRole("button", { name: SIGN_IN_AGAIN_BUTTON })
      ).toBeTruthy();
      expect(screen.queryByRole("status")).toBeNull();
      unmount();

      render(<SessionEndedNotice />);
      const status = screen.getByRole("status", { name: "Sua sessão acabou" });
      expect(status.textContent).toContain(SESSION_ENDED_TITLE);
      expect(
        screen.getByRole("button", { name: SIGN_IN_AGAIN_BUTTON })
      ).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  describe("o foco", () => {
    it("sem campo ativo o aviso é levado ao centro da tela e recebe o foco", () => {
      render(<SessionEndedNotice alone />);

      expect(document.activeElement).toBe(noticeElement());
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    });

    it.each([
      ["input", () => document.createElement("input")],
      ["select", () => document.createElement("select")],
      ["textarea", () => document.createElement("textarea")],
      ["contenteditable", editable],
      ["elemento dentro de um contenteditable", insideEditable],
    ])(
      "com um %s ativo o aviso não rouba o foco nem mexe na página",
      (_name, build) => {
        const field = appendActive(build);
        expect(document.activeElement).toBe(field);

        render(<SessionEndedNotice alone />);

        expect(document.activeElement).toBe(field);
        expect(scrollIntoView).not.toHaveBeenCalled();
      }
    );

    it("com um botão ativo, que não é campo, o aviso recebe o foco", () => {
      const button = appendActive(() => document.createElement("button"));
      expect(document.activeElement).toBe(button);

      render(<SessionEndedNotice alone />);

      expect(document.activeElement).toBe(noticeElement());
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });
  });

  describe("a descrição", () => {
    it("diz a frase de entrar de novo antes do aviso do digitado e do botão", () => {
      markUnsent();

      render(<SessionEndedNotice />);

      const paragraphs = screen
        .getByRole("status", { name: "Sua sessão acabou" })
        .querySelectorAll("p, button");
      expect(Array.from(paragraphs, (element) => element.textContent)).toEqual([
        SESSION_ENDED_HINT,
        UNSENT_INPUT_WARNING,
        "Entrar de novo",
      ]);
    });
  });

  describe("o digitado", () => {
    it("sem trabalho pendente não avisa que o digitado pode se perder", () => {
      render(<SessionEndedNotice />);

      expect(screen.queryByText(UNSENT_INPUT_WARNING)).toBeNull();
    });

    it("com trabalho pendente antes de montar o aviso diz que o digitado pode se perder", () => {
      markUnsent();

      render(<SessionEndedNotice />);

      expect(screen.getByText(UNSENT_INPUT_WARNING)).toBeDefined();
    });

    it("com o aviso já montado, o aviso do digitado aparece e some com o trabalho pendente", () => {
      render(<SessionEndedNotice />);
      expect(screen.queryByText(UNSENT_INPUT_WARNING)).toBeNull();

      markUnsent();
      expect(screen.getByText(UNSENT_INPUT_WARNING)).toBeDefined();

      act(() => {
        for (const clear of clearers.splice(0)) {
          clear();
        }
      });
      expect(screen.queryByText(UNSENT_INPUT_WARNING)).toBeNull();
    });
  });

  describe("entrar de novo", () => {
    it("sai pela sessão encerrada, voltando para a página em que a pessoa está", () => {
      render(<SessionEndedNotice alone />);

      fireEvent.click(
        screen.getByRole("button", { name: SIGN_IN_AGAIN_BUTTON })
      );

      expect(mocks.leaveSessionOver).toHaveBeenCalledTimes(1);
      expect(mocks.leaveSessionOver).toHaveBeenCalledWith(
        mocks.runtime,
        "/products?aba=categorias"
      );
    });

    it("o returnTo da prop vence a página em que a pessoa está", () => {
      render(<SessionEndedNotice alone returnTo="/vendas" />);

      fireEvent.click(
        screen.getByRole("button", { name: SIGN_IN_AGAIN_BUTTON })
      );

      expect(mocks.leaveSessionOver).toHaveBeenCalledWith(
        mocks.runtime,
        "/vendas"
      );
    });

    it("o segundo toque em Entrar de novo não sai duas vezes", () => {
      render(<SessionEndedNotice alone />);

      fireEvent.click(
        screen.getByRole("button", { name: SIGN_IN_AGAIN_BUTTON })
      );

      const opening = screen.getByRole("button", {
        name: SIGN_IN_AGAIN_OPENING,
      }) as HTMLButtonElement;
      expect(opening.getAttribute("aria-busy")).toBe("true");
      expect(opening.disabled).toBe(true);

      fireEvent.click(opening);

      expect(mocks.leaveSessionOver).toHaveBeenCalledTimes(1);
    });

    it("na tela de entrada ela nunca é o destino de volta", () => {
      window.history.replaceState({}, "", "/entrar");
      render(<SessionEndedNotice alone />);

      fireEvent.click(
        screen.getByRole("button", { name: SIGN_IN_AGAIN_BUTTON })
      );

      expect(mocks.leaveSessionOver).toHaveBeenCalledTimes(1);
      expect(mocks.leaveSessionOver).toHaveBeenCalledWith(
        mocks.runtime,
        undefined
      );
    });
  });
});
