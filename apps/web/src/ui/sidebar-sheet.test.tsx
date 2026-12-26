// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useCallback } from "react";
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
  cleanup();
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

function openPanel() {
  render(
    <SidebarProvider>
      <More />
      <Sidebar mobileTitle="Mais">
        <a href="#estoque">Estoque</a>
      </Sidebar>
    </SidebarProvider>
  );
  fireEvent.click(screen.getByText("Mais", { selector: "button" }));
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
const more = () => screen.getByText("Mais", { selector: "button" });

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
    screen.getByRole("button", { name: "Fechar" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(panel.open).toBe(false);
    expect(document.activeElement?.textContent).toBe("Mais");
  });

  it("um toque dentro não fecha; um toque no véu fecha", () => {
    screenOf.coarse = true;
    const panel = openPanel();
    fireEvent.click(screen.getByText("Estoque"));
    expect(panel.open).toBe(true);
    fireEvent.click(panel);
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
    fireEvent.click(more());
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
