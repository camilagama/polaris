// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COLLAPSIBLE_QUERY } from "@/lib/breakpoints";
import { Sidebar, SidebarMenuButton, SidebarProvider } from "./sidebar";

const TIP = "Estoque";

const mounted: (() => void)[] = [];

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("sidebar_state", "false");
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: query === COLLAPSIBLE_QUERY,
    media: query,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe("a dica do menu recolhido", () => {
  it("abre à direita do ícone", async () => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() =>
      root.render(
        <SidebarProvider>
          <Sidebar mobileTitle="Mais">
            <SidebarMenuButton href="/estoque" tooltip={TIP}>
              <span>{TIP}</span>
            </SidebarMenuButton>
          </Sidebar>
        </SidebarProvider>
      )
    );
    mounted.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    await act(async () => {
      document.querySelector<HTMLAnchorElement>("a")?.focus();
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      const tip = document.querySelector("[data-slot='tooltip-content']");
      expect(tip?.textContent).toBe(TIP);
      expect(tip?.getAttribute("data-side")).toBe("right");
    });
  });
});
