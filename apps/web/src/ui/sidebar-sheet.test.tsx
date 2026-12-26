// @vitest-environment happy-dom
import { act, type ReactElement, useCallback } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COLLAPSIBLE_QUERY, PHONE_QUERY } from "@/lib/breakpoints";
import { Sidebar, SidebarProvider, useSidebar } from "./sidebar";

/** The panel exists below 760 px: on a phone it leaves at once, in a narrow window of a computer it slides out. */
const screenOf = { coarse: false, width: 500 };
const listeners = new Set<() => void>();

const resize = (width: number) =>
  act(() => {
    screenOf.width = width;
    for (const listener of [...listeners]) {
      listener();
    }
  });

const mounted: (() => void)[] = [];

function mount(element: ReactElement) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(element));
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return {
    container,
    rerender: (next: ReactElement) => act(() => root.render(next)),
  };
}

function unmountAll() {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
}

beforeEach(() => {
  screenOf.coarse = false;
  screenOf.width = 500;
  listeners.clear();
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("innerWidth", 500);
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: (_type: string, listener: () => void) =>
      listeners.add(listener),
    get matches() {
      return (
        (query === PHONE_QUERY && screenOf.width < 760) ||
        (query === COLLAPSIBLE_QUERY && screenOf.width >= 1024) ||
        (query === "(pointer: coarse)" && screenOf.coarse)
      );
    },
    media: query,
    removeEventListener: (_type: string, listener: () => void) =>
      listeners.delete(listener),
  }));
});

afterEach(() => {
  unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function More() {
  const { mobileTrigger, setOpenMobile } = useSidebar();
  const open = useCallback(() => setOpenMobile(true), [setOpenMobile]);
  return (
    <button onClick={open} ref={mobileTrigger} type="button">
      Mais
    </button>
  );
}

const click = (element: HTMLElement) => act(() => element.click());

/** The "Mais" of the page: the first button drawn, before the panel. */
const more = () => {
  const button = document.querySelector("button");
  if (button?.textContent !== "Mais") {
    throw new Error("sem o botão Mais");
  }
  return button;
};

const closeButton = () => {
  const button = document.querySelector<HTMLButtonElement>("dialog button");
  if (button?.textContent !== "Fechar") {
    throw new Error("sem o botão Fechar");
  }
  return button;
};

const panelLink = () => {
  const link = document.querySelector<HTMLAnchorElement>("dialog a");
  if (!link) {
    throw new Error("sem o link do painel");
  }
  return link;
};

function openPanel() {
  mount(
    <SidebarProvider>
      <More />
      <Sidebar mobileTitle="Mais">
        <a href="#estoque">Estoque</a>
      </Sidebar>
    </SidebarProvider>
  );
  click(more());
  const panel = document.querySelector("dialog");
  if (!panel?.open) {
    throw new Error("o painel não abriu");
  }
  return panel;
}

/** False when the browser's own closing of the dialog was cancelled. */
const escapeKey = (panel: HTMLDialogElement) => {
  let goesOn = true;
  act(() => {
    goesOn = panel.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  return goesOn;
};

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("o painel do celular", () => {
  it("no telefone fecha na hora, sem esperar animação", () => {
    screenOf.coarse = true;
    const panel = openPanel();
    escapeKey(panel);
    expect(panel.open).toBe(false);
  });

  it("ao fechar, o foco volta ao botão Mais", () => {
    screenOf.coarse = true;
    const panel = openPanel();
    closeButton().focus();
    click(closeButton());
    expect(panel.open).toBe(false);
    expect(document.activeElement?.textContent).toBe("Mais");
  });

  it("um toque dentro não fecha; um toque no véu fecha", () => {
    screenOf.coarse = true;
    const panel = openPanel();
    click(panelLink());
    expect(panel.open).toBe(true);
    click(panel);
    expect(panel.open).toBe(false);
  });
});

describe("o painel numa janela estreita do computador", () => {
  it("o Escape não fecha de uma vez: a saída roda e o painel fecha depois, mesmo sem o fim da animação", () => {
    const panel = openPanel();
    expect(escapeKey(panel)).toBe(false);
    expect(panel.open).toBe(true);
    expect(panel.hasAttribute("data-closing")).toBe(true);
    wait(400);
    expect(panel.open).toBe(false);
  });

  it("pedido de novo enquanto saía, fica aberto", () => {
    const panel = openPanel();
    escapeKey(panel);
    wait(100);
    click(more());
    wait(400);
    expect(panel.open).toBe(true);
    expect(panel.hasAttribute("data-closing")).toBe(false);
  });

  it("alargada com o painel aberto e estreitada de novo, o painel não volta sozinho", () => {
    openPanel();
    resize(1280);
    expect(document.querySelector("dialog")).toBeNull();
    resize(500);
    expect(document.querySelector("dialog")?.open).toBe(false);
  });
});
