// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LazyScreen } from "./lazy-screen";
import { ScreenTabs } from "./screen-tabs";
import {
  ScreenTitle,
  TabPanelScope,
  TabTitleSlotProvider,
  TitleLine,
} from "./screen-title";

vi.mock("./address", () => ({
  replaceAddress: vi.fn(),
  useAddress: () => ({ pathname: "/configuracoes", search: "?aba=assinatura" }),
}));

const BACK = {
  href: "/configuracoes",
  label: "Voltar para Configurações",
};

function screenOf(content: ReactNode): LazyScreen {
  const Screen = () => content;
  return Object.assign(Screen, { reset: () => undefined });
}

function failing(): LazyScreen {
  const Screen = (): never => {
    throw new Error("a tela não abriu");
  };
  return Object.assign(Screen, { reset: () => undefined });
}

function pending(): LazyScreen {
  const never = new Promise<never>(() => undefined);
  const Screen = (): never => {
    throw never;
  };
  return Object.assign(Screen, { reset: () => undefined });
}

const hosts: HTMLElement[] = [];
const roots: Root[] = [];

function draw(screen: LazyScreen, showMenu = false) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => {
    root.render(
      <ScreenTabs
        label="Configurações da loja"
        panels={[{ Screen: screen, value: "assinatura" }]}
        phone={{ back: BACK, menu: <p>menu</p>, showMenu }}
        screen="settings"
        title="Configurações da loja"
      />
    );
  });
  return { host, root };
}

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) {
      root.unmount();
    }
  });
  for (const host of hosts.splice(0)) {
    host.remove();
  }
});

function lineOf(host: HTMLElement): HTMLElement {
  const line = host.querySelector<HTMLElement>("[data-title-line]");
  if (!line) {
    throw new Error("sem linha de título");
  }
  return line;
}

describe("Configurações no celular: a seta e o título da aba na mesma linha", () => {
  it("o título visível da aba é um h2 em text-title, depois da seta, na linha dela, e o h1 da lista fica só para o leitor de tela", () => {
    const { host } = draw(
      screenOf(
        <TitleLine>
          <ScreenTitle>Assinatura</ScreenTitle>
        </TitleLine>
      )
    );
    const line = lineOf(host);
    const heading = line.querySelector("h2");
    expect(heading?.textContent).toBe("Assinatura");
    expect(heading?.className).toContain("text-title");
    expect(heading?.className).not.toContain("text-section");
    expect(heading?.className).not.toContain("sr-only");
    const back = line.querySelector("a[data-back]");
    expect(back?.getAttribute("aria-label")).toBe(BACK.label);
    expect(
      [...line.querySelectorAll("a[data-back], h2")].map((node) => node.tagName)
    ).toEqual(["A", "H2"]);
    const headings = host.querySelectorAll("h1, h2");
    expect([...headings].map((node) => node.tagName)).toEqual(["H1", "H2"]);
    expect(host.querySelector("h1")?.className).toContain("sr-only");
    expect(host.querySelector("h1")?.textContent).toBe("Configurações da loja");
    expect(host.textContent?.split("Assinatura")).toHaveLength(2);
  });

  it("a ação da aba fica em outra linha, depois da que tem a seta e o título", () => {
    const { host } = draw(
      screenOf(
        <TitleLine
          action={<button type="button">Nova forma de receber</button>}
        >
          <ScreenTitle>Formas de receber</ScreenTitle>
        </TitleLine>
      )
    );
    const lines = host.querySelectorAll("[data-title-line]");
    expect(lines).toHaveLength(2);
    expect(lines[0]?.querySelector("a[data-back]")).not.toBeNull();
    expect(lines[0]?.querySelector("h2")?.textContent).toBe(
      "Formas de receber"
    );
    expect(lines[0]?.querySelector("button")).toBeNull();
    expect(lines[1]?.querySelector("button")?.textContent).toBe(
      "Nova forma de receber"
    );
    expect(lines[1]?.querySelector("h2")).toBeNull();
  });

  it("o (i) de ajuda vem logo depois do título, na mesma linha da seta", () => {
    const { host } = draw(
      screenOf(
        <ScreenTitle help={<button type="button">Sobre o catálogo</button>}>
          Catálogo público
        </ScreenTitle>
      )
    );
    const line = lineOf(host);
    const heading = line.querySelector("h2");
    expect(heading?.textContent).toBe("Catálogo público");
    expect(heading?.nextElementSibling?.textContent).toBe("Sobre o catálogo");
    expect(line.querySelector("a[data-back]")).not.toBeNull();
  });

  it("enquanto a aba carrega, a seta fica sozinha na linha e o h1 é o único título", () => {
    const { host } = draw(pending());
    const line = lineOf(host);
    expect(line.querySelector("a[data-back]")).not.toBeNull();
    expect(host.querySelectorAll("h2")).toHaveLength(0);
    expect(host.querySelectorAll("h1")).toHaveLength(1);
  });

  it("com a lista aberta não há seta nem título de aba", () => {
    const { host } = draw(
      screenOf(<ScreenTitle>Assinatura</ScreenTitle>),
      true
    );
    expect(host.querySelector("a[data-back]")).toBeNull();
    expect(host.textContent).toContain("menu");
    expect(host.querySelectorAll("h1")).toHaveLength(1);
  });
  it("o painel de falha da aba fica no lugar dele, em text-section, e a seta fica sozinha na linha", () => {
    const quiet = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const { host } = draw(failing());
    quiet.mockRestore();
    const line = lineOf(host);
    expect(line.querySelector("a[data-back]")).not.toBeNull();
    expect(line.querySelector("h2")).toBeNull();
    const panel = host.querySelector("section h2");
    expect(panel?.className).toContain("text-section");
    expect(panel?.className).not.toContain("text-title");
  });

  it("uma aba mantida desenhada e escondida não leva o título para a linha da seta", () => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    const slot = document.createElement("div");
    document.body.append(host, slot);
    hosts.push(host, slot);
    const root = createRoot(host);
    roots.push(root);
    act(() => {
      root.render(
        <TabTitleSlotProvider value={slot}>
          <TabPanelScope active={false}>
            <ScreenTitle>Assinatura</ScreenTitle>
          </TabPanelScope>
        </TabTitleSlotProvider>
      );
    });
    expect(slot.querySelector("h2")).toBeNull();
    expect(host.querySelector("h2")?.className).toContain("text-section");
  });
});
