// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepForReturn, takeKept } from "../lib/kept-for-return";
import type { PlanNoticeFacts } from "../subscription/plan-notice";
import { navigateInApp, useAddress } from "./address";
import { GraceNoticeSlot } from "./grace-notice";
import { SUBSCRIPTION_HREF } from "./navigation-model";

const NOW = new Date("2026-06-10T15:00:00.000Z");

const inGrace: PlanNoticeFacts = {
  accessEndsAt: "2026-06-14T15:00:00.000Z",
  nextChargeOn: null,
  organizationId: "org-a",
  readAt: NOW.getTime(),
  state: "grace",
  variants: null,
};
const paid: PlanNoticeFacts = {
  ...inGrace,
  accessEndsAt: null,
  state: "active",
};

vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));

function Screen({
  facts,
  onSubscription = false,
}: {
  facts: PlanNoticeFacts | null;
  onSubscription?: boolean;
}): ReactElement {
  return (
    <div>
      <button id="menu" type="button">
        Menu
      </button>
      <main id="conteudo" tabIndex={-1}>
        <GraceNoticeSlot facts={facts} onSubscription={onSubscription} />
        <button id="body-control" type="button">
          Corpo
        </button>
      </main>
    </div>
  );
}

/** The shell as far as the notice goes: the screen is the one of the address. */
function Shell(): ReactElement {
  const { search } = useAddress();
  return (
    <Screen
      facts={inGrace}
      onSubscription={search.includes("aba=assinatura")}
    />
  );
}

const address = () => `${window.location.pathname}${window.location.search}`;

const settle = () => act(() => vi.runAllTimers());

const link = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>("[data-grace-notice] a");
  if (found === null) {
    throw new Error("o link do aviso não está na tela");
  }
  return found;
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date", "setTimeout"] });
  (document.activeElement as HTMLElement | null)?.blur();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o aviso de pagamento não confirmado sai e o foco não cai no corpo da página", () => {
  it("o foco no link: o plano volta em dia, o aviso sai e o foco vai a #conteudo", () => {
    const view = render(<Screen facts={inGrace} />);
    link().focus();
    expect(document.activeElement).toBe(link());
    view.rerender(<Screen facts={paid} />);
    expect(document.querySelector("[data-grace-notice]")).toBeNull();
    settle();
    expect(document.activeElement).toBe(document.getElementById("conteudo"));
  });

  it("o foco em outro controle: o aviso sai e o foco fica lá", () => {
    const view = render(<Screen facts={inGrace} />);
    const menu = document.getElementById("menu");
    menu?.focus();
    view.rerender(<Screen facts={paid} />);
    expect(document.querySelector("[data-grace-notice]")).toBeNull();
    settle();
    expect(document.activeElement).toBe(menu);
  });

  it("o foco no corpo da página, sem controle: o aviso sai e nada toma o foco", () => {
    const view = render(<Screen facts={inGrace} />);
    expect(document.activeElement).toBe(document.body);
    view.rerender(<Screen facts={paid} />);
    expect(document.querySelector("[data-grace-notice]")).toBeNull();
    settle();
    expect(document.activeElement).toBe(document.body);
  });

  it("tocar em Abrir Assinatura: o aviso não puxa o foco para #conteudo", () => {
    const view = render(<Screen facts={inGrace} />);
    const open = link();
    open.addEventListener("click", (event) => event.preventDefault());
    open.focus();
    fireEvent.click(open);
    view.rerender(<Screen facts={null} onSubscription />);
    settle();
    expect(document.activeElement).toBe(document.body);
  });

  it("Ctrl+clique no link não navega: o aviso sai e o foco vai a #conteudo", () => {
    const view = render(<Screen facts={inGrace} />);
    const open = link();
    open.addEventListener("click", (event) => event.preventDefault());
    open.focus();
    fireEvent.click(open, { ctrlKey: true });
    view.rerender(<Screen facts={paid} />);
    settle();
    expect(document.activeElement).toBe(document.getElementById("conteudo"));
  });

  it.each([
    ["Meta", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["o botão do meio", { button: 1 }],
  ])(
    "%s+clique no link não navega: o aviso sai e o foco vai a #conteudo",
    (_name, init) => {
      const view = render(<Screen facts={inGrace} />);
      const open = link();
      open.addEventListener("click", (event) => event.preventDefault());
      open.focus();
      fireEvent.click(open, init);
      view.rerender(<Screen facts={paid} />);
      settle();
      expect(document.activeElement).toBe(document.getElementById("conteudo"));
    }
  );

  it("seguir Abrir Assinatura pelo teclado abre a tela dentro do app, com o foco no conteúdo e não no corpo da página; ao sair, o aviso volta", () => {
    window.history.replaceState(null, "", "/expenses");
    render(<Shell />);
    link().focus();
    // Enter on a link is a click of the main button with no key held
    fireEvent.click(link());
    settle();
    expect(address()).toBe(SUBSCRIPTION_HREF);
    expect(document.querySelector("[data-grace-notice]")).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("conteudo"));
    act(() => navigateInApp("/expenses"));
    settle();
    expect(link()).toBeTruthy();
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Meta", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["o botão do meio", { button: 1 }],
  ])(
    "%s+clique fica com o navegador: o app não troca de tela",
    (_name, init) => {
      window.history.replaceState(null, "", "/expenses");
      render(<Shell />);
      let takenByApp: boolean | undefined;
      // after the app's handler, which React runs at the root: then the environment is kept from navigating
      window.addEventListener(
        "click",
        (event) => {
          takenByApp = event.defaultPrevented;
          event.preventDefault();
        },
        { once: true }
      );
      fireEvent.click(link(), init);
      settle();
      expect(takenByApp).toBe(false);
      expect(address()).toBe("/expenses");
    }
  );

  it("o clique no link pede à tela que sai para guardar o rascunho da volta", () => {
    window.history.replaceState(null, "", "/expenses");
    render(<Shell />);
    fireEvent.click(link());
    settle();
    keepForReturn("rascunho", "digitado");
    expect(takeKept("rascunho")).toBe("digitado");
  });

  it("voltar da Assinatura: o link usado antes não suprime o foco da nova visita", () => {
    const view = render(<Screen facts={inGrace} />);
    const open = link();
    open.addEventListener("click", (event) => event.preventDefault());
    open.focus();
    fireEvent.click(open);
    view.rerender(<Screen facts={inGrace} onSubscription />);
    view.rerender(<Screen facts={inGrace} />);
    link().focus();
    view.rerender(<Screen facts={paid} />);
    settle();
    expect(document.activeElement).toBe(document.getElementById("conteudo"));
  });
});
