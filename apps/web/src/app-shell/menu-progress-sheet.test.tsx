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
import { Sidebar, SidebarProvider, useSidebar } from "@/ui/sidebar";
import { PHONE_QUERY } from "../lib/breakpoints";
import { MenuProgress } from "./menu-progress";

const STEPS = /^Primeiros passos/;

function More() {
  const { setOpenMobile } = useSidebar();
  const open = useCallback(() => setOpenMobile(true), [setOpenMobile]);
  return (
    <button onClick={open} type="button">
      Mais
    </button>
  );
}

const panel = () => document.querySelector("dialog") as HTMLDialogElement;

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: query === PHONE_QUERY,
    media: query,
    removeEventListener: () => undefined,
  }));
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("os primeiros passos na folha Mais", () => {
  it("no próprio Início, tocar neles fecha a folha para o bloco aparecer", () => {
    render(
      <SidebarProvider>
        <More />
        <Sidebar mobileTitle="Mais" side="right">
          <MenuProgress chargeDay={null} firstSteps={2} />
        </Sidebar>
      </SidebarProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Mais" }));
    expect(panel().open).toBe(true);
    act(() => {
      fireEvent.click(screen.getByRole("link", { name: STEPS }));
    });
    expect(panel().open).toBe(false);
  });
});
