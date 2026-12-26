// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COLLAPSIBLE_QUERY, PHONE_QUERY } from "@/lib/breakpoints";
import {
  Sidebar,
  SidebarMenuButton,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "./sidebar";

const FOLD = "Recolher menu";
const UNFOLD = "Expandir menu";
const TIP = "Dica do Estoque";

let width = 1280;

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
  width = 1280;
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches:
      (query === PHONE_QUERY && width < 760) ||
      (query === COLLAPSIBLE_QUERY && width >= 1024),
    media: query,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

const draw = () =>
  mount(
    <SidebarProvider>
      <SidebarTrigger />
      <Sidebar mobileTitle="Mais">
        <SidebarMenuButton href="/estoque" tooltip={TIP}>
          <span>Estoque</span>
        </SidebarMenuButton>
        <SidebarRail />
      </Sidebar>
    </SidebarProvider>
  );

const column = () => document.querySelector("[data-slot='sidebar']");
const folded = () => column()?.getAttribute("data-collapsible") === "icon";
/** The header button, found by the name it says now. */
const trigger = (name: string) => {
  const button = document.querySelector<HTMLButtonElement>(
    "[data-sidebar='trigger']"
  );
  if (button?.textContent !== name) {
    throw new Error(`o botão não se chama ${name}`);
  }
  return button;
};
const click = (element: HTMLElement) => act(() => element.click());
const rail = () =>
  document.querySelector<HTMLButtonElement>("[data-sidebar='rail']");

/** False when the browser's own action for the keys was cancelled. */
const press = (keys: KeyboardEventInit) => {
  let goesOn = true;
  act(() => {
    goesOn = document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ...keys,
      })
    );
  });
  return goesOn;
};

describe("o botão de recolher", () => {
  it("diz se o menu está aberto e o que o clique faz", () => {
    draw();
    expect(trigger(FOLD).getAttribute("aria-expanded")).toBe("true");
    click(trigger(FOLD));
    expect(folded()).toBe(true);
    expect(trigger(UNFOLD).getAttribute("aria-expanded")).toBe("false");
  });
});

describe("a escolha guardada no aparelho", () => {
  it("a coluna recolhida continua recolhida na próxima abertura", () => {
    draw();
    click(trigger(FOLD));
    unmountAll();
    draw();
    expect(folded()).toBe(true);
  });

  it("onde o navegador não deixa ler o que guardou, abre expandida", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("recusado");
      },
    });
    draw();
    expect(folded()).toBe(false);
  });
});

describe("o atalho Ctrl+B", () => {
  it.each([
    ["Ctrl+B", { ctrlKey: true, key: "b" }],
    ["⌘B", { key: "b", metaKey: true }],
    ["Ctrl+B com Caps Lock", { ctrlKey: true, key: "B" }],
  ])("%s recolhe e não chega ao navegador", (_name, keys) => {
    draw();
    expect(press(keys)).toBe(false);
    expect(folded()).toBe(true);
  });

  it.each([
    ["a letra b sozinha", { key: "b" }],
    ["a tecla segurada", { ctrlKey: true, key: "b", repeat: true }],
    ["Ctrl+Shift+B", { ctrlKey: true, key: "B", shiftKey: true }],
    ["AltGr+B (Ctrl com Alt)", { altKey: true, ctrlKey: true, key: "b" }],
  ])("%s não mexe no menu e segue para o navegador", (_name, keys) => {
    draw();
    expect(press(keys)).toBe(true);
    expect(folded()).toBe(false);
  });
});

describe("entre 760 e 1023 px", () => {
  it("o menu recolhido antes aparece inteiro, sem trilho para clicar", () => {
    window.localStorage.setItem("sidebar_state", "false");
    width = 900;
    draw();
    expect(column()?.getAttribute("data-state")).toBe("expanded");
    expect(folded()).toBe(false);
    expect(rail()).toBeNull();
  });

  it("a partir de 1024 px o trilho recolhe", () => {
    draw();
    const edge = rail();
    expect(edge?.title).toBe(FOLD);
    click(edge as HTMLButtonElement);
    expect(folded()).toBe(true);
  });
});

describe("a dica do item", () => {
  const focusLink = () =>
    act(async () => {
      document.querySelector<HTMLAnchorElement>("a")?.focus();
      await Promise.resolve();
    });

  it("aparece com o menu recolhido", async () => {
    window.localStorage.setItem("sidebar_state", "false");
    draw();
    await focusLink();
    await vi.waitFor(() => expect(document.body.textContent).toContain(TIP));
  });

  it("não aparece com o menu aberto, que já escreve o nome", async () => {
    draw();
    await focusLink();
    expect(document.body.textContent).not.toContain(TIP);
  });
});
