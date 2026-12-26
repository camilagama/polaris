// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterBar } from "@/ui/filter-bar";
import type { FilterField, FilterRule } from "@/ui/filter-bar-model";

/** The animated layer arrives when the test lets it, as a download that finishes while the person is in the bar. */
const download = vi.hoisted(() => {
  const arrived = new EventTarget();
  return {
    arrive: () => arrived.dispatchEvent(new Event("arrive")),
    done: new Promise((resolve) =>
      arrived.addEventListener("arrive", resolve, { once: true })
    ),
  };
});

vi.mock("@/ui/filter-bar-motion", async () => {
  await download.done;
  return {
    PillFrame: ({ children }: { children: ReactNode }) => (
      <div data-animated="">{children}</div>
    ),
    PillList: ({ children }: { children: ReactNode }) => children,
  };
});

const FIELDS: FilterField[] = [
  { id: "cliente", label: "Cliente", type: "text" },
];
const RULES: FilterRule[] = [{ fieldId: "cliente", value: "Maria" }];
const originalMatchMedia = window.matchMedia;
let unmount: (() => void) | null = null;

afterEach(() => {
  unmount?.();
  unmount = null;
  document.body.replaceChildren();
  Reflect.set(window, "matchMedia", originalMatchMedia);
});

describe("a camada animada das pílulas", () => {
  it("não troca as pílulas enquanto o foco está na barra, e entra quando ele sai", async () => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    // computador com mouse e movimento completo: nem tela pequena, nem toque, nem movimento reduzido
    Reflect.set(window, "matchMedia", (query: string) => ({
      addEventListener: () => undefined,
      matches: false,
      media: query,
      removeEventListener: () => undefined,
    }));
    const host = document.createElement("div");
    const outside = document.createElement("button");
    document.body.append(host, outside);
    const root = createRoot(host);
    act(() =>
      root.render(
        <FilterBar
          fields={FIELDS}
          label="Filtrar vendas"
          onChange={vi.fn()}
          value={RULES}
        />
      )
    );
    unmount = () => act(() => root.unmount());
    const pill = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Cliente: Maria, editar"]'
    ) as HTMLButtonElement;
    act(() => pill.focus());

    await act(async () => {
      download.arrive();
      await vi.dynamicImportSettled();
    });
    expect(pill.isConnected).toBe(true);
    expect(document.activeElement).toBe(pill);
    expect(document.querySelector("[data-animated]")).toBeNull();

    act(() => outside.focus());
    expect(document.querySelector("[data-animated]")).not.toBeNull();
  });
});
