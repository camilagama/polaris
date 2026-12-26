// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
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
  cleanup();
  vi.unstubAllGlobals();
});

const draw = () =>
  render(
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
const trigger = (name: string) => screen.getByRole("button", { name });
const rail = () =>
  document.querySelector<HTMLButtonElement>("[data-sidebar='rail']");

/** False when the browser's own action for the keys was cancelled. */
const press = (keys: KeyboardEventInit) =>
  fireEvent.keyDown(document.body, keys);

describe("o botão de recolher", () => {
  it("diz se o menu está aberto e o que o clique faz", () => {
    draw();
    expect(trigger(FOLD).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(trigger(FOLD));
    expect(folded()).toBe(true);
    expect(trigger(UNFOLD).getAttribute("aria-expanded")).toBe("false");
  });
});

describe("a escolha guardada no aparelho", () => {
  it("a coluna recolhida continua recolhida na próxima abertura", () => {
    draw();
    fireEvent.click(trigger(FOLD));
    cleanup();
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
    fireEvent.click(edge as HTMLButtonElement);
    expect(folded()).toBe(true);
  });
});

describe("a dica do item", () => {
  const focusLink = () =>
    act(async () => {
      screen.getByRole("link", { name: "Estoque" }).focus();
      await Promise.resolve();
    });

  it("aparece com o menu recolhido", async () => {
    window.localStorage.setItem("sidebar_state", "false");
    draw();
    await focusLink();
    expect(await screen.findByText(TIP)).not.toBeNull();
  });

  it("não aparece com o menu aberto, que já escreve o nome", async () => {
    draw();
    await focusLink();
    expect(screen.queryByText(TIP)).toBeNull();
  });
});
