// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLOW_READ_TEXT } from "@/lib/read-wait-text";
import { ListBlock } from "./list-block";

const frame = (withMore: boolean) =>
  renderToStaticMarkup(
    <ListBlock count="2 itens" state="rows" title="Itens">
      <ListBlock.Row>um</ListBlock.Row>
      {withMore ? (
        <ListBlock.More>
          <button type="button">Carregar mais</button>
        </ListBlock.More>
      ) : null}
      <ListBlock.Total count="1 item" value="R$ 1,00" />
      <ListBlock.Row>dois</ListBlock.Row>
    </ListBlock>
  );

describe("ListBlock.More", () => {
  it("fica depois das linhas e antes do total, mesmo declarado entre elas", () => {
    const html = frame(true);
    expect(html.indexOf("dois")).toBeLessThan(
      html.indexOf("data-list-block-more")
    );
    expect(html.indexOf("data-list-block-more")).toBeLessThan(
      html.indexOf("data-list-total")
    );
  });

  it("centraliza o botão e o abre na largura toda no celular", () => {
    const html = frame(true);
    const more = html.slice(html.indexOf("data-list-block-more") - 200);
    expect(more).toContain("justify-center");
    expect(more).toContain("max-md:*:w-full");
  });

  it("não desenha nada sem o botão", () => {
    expect(frame(false)).not.toContain("data-list-block-more");
  });
});

const BORDER_OR_BACKGROUND = /border|bg-/;
const NOW = new Date("2026-03-04T15:00:00Z");

const mounted: (() => void)[] = [];

function mount(node: ReactNode) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(node));
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return {
    container,
    rerender(next: ReactNode) {
      act(() => root.render(next));
    },
  };
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const loading = (
  <ListBlock
    count=""
    skeleton={<span>forma</span>}
    state="loading"
    title="Produtos"
  />
);
const ready = (
  <ListBlock count="2 produtos" state="rows" title="Produtos">
    <ListBlock.Row>um</ListBlock.Row>
  </ListBlock>
);

function countText(container: HTMLElement) {
  return container.querySelector("[data-list-count]")?.textContent;
}

function lineText(container: HTMLElement) {
  return container.querySelector("[data-list-slow-read]")?.textContent;
}

describe("ListBlock: a frase de espera", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: NOW,
      toFake: ["Date", "setTimeout", "clearTimeout"],
    });
  });

  afterEach(() => {
    for (const unmount of mounted.splice(0)) {
      unmount();
    }
    vi.useRealTimers();
  });

  it("desktop: a vaga do total fica vazia por 3 s em loading e depois diz a frase", () => {
    const { container } = mount(loading);
    expect(countText(container)).toBe("");
    advance(2999);
    expect(countText(container)).toBe("");
    advance(1);
    expect(countText(container)).toBe(SLOW_READ_TEXT);
  });

  it("celular: a linha do corpo existe vazia desde o início, depois do esqueleto, e diz a frase aos 3 s", () => {
    const { container } = mount(loading);
    const line = container.querySelector("[data-list-slow-read]");
    expect(line).not.toBeNull();
    expect(line?.previousElementSibling?.getAttribute("aria-hidden")).toBe(
      "true"
    );
    expect(lineText(container)).toBe("");
    advance(2999);
    expect(lineText(container)).toBe("");
    advance(1);
    expect(lineText(container)).toBe(SLOW_READ_TEXT);
  });

  it("cada posição vale por largura: a da vaga some abaixo de md e a do corpo some de md para cima", () => {
    const { container } = mount(loading);
    advance(3000);
    const inCount = container.querySelector("[data-list-count] span");
    const inLine = container.querySelector("[data-list-slow-read]");
    expect(inCount?.className).toContain("max-md:hidden");
    expect(inLine?.className).toContain("md:hidden");
    expect(inLine?.className).not.toContain("max-md:hidden");
  });

  it("a linha do corpo tem a classe de texto de apoio da vaga, sem borda nem fundo", () => {
    const { container } = mount(loading);
    const line = container.querySelector("[data-list-slow-read]");
    const count = container.querySelector("[data-list-count]");
    expect(line?.className).toContain("min-h-5");
    expect(line?.className).toContain("text-support");
    expect(count?.className).toContain("text-support");
    expect(line?.className).not.toMatch(BORDER_OR_BACKGROUND);
    expect(line?.parentElement?.className).not.toContain("divide-y");
  });

  it("a frase some quando a lista deixa de carregar, nas duas posições, e a espera seguinte conta 3 s de novo", () => {
    const view = mount(loading);
    advance(3000);
    expect(countText(view.container)).toBe(SLOW_READ_TEXT);
    expect(lineText(view.container)).toBe(SLOW_READ_TEXT);

    view.rerender(ready);
    expect(countText(view.container)).toBe("2 produtos");
    expect(view.container.querySelector("[data-list-slow-read]")).toBeNull();
    expect(view.container.textContent).not.toContain(SLOW_READ_TEXT);

    view.rerender(loading);
    expect(countText(view.container)).toBe("");
    expect(lineText(view.container)).toBe("");
    advance(2999);
    expect(countText(view.container)).toBe("");
    expect(lineText(view.container)).toBe("");
    advance(1);
    expect(countText(view.container)).toBe(SLOW_READ_TEXT);
    expect(lineText(view.container)).toBe(SLOW_READ_TEXT);
  });

  it("a lista pronta não ganha linha vazia", () => {
    const { container } = mount(ready);
    expect(container.querySelector("[data-list-slow-read]")).toBeNull();
  });

  it("as duas posições existem no DOM, cada uma numa região ao vivo, e o único status é o do painel, que diz só Carregando… (a visibilidade por largura é do e2e)", () => {
    const { container } = mount(loading);
    advance(3000);
    const statuses = [...container.querySelectorAll('[role="status"]')];
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toBe("Carregando…");
    expect(
      container.querySelector("[data-list-count]")?.getAttribute("aria-live")
    ).toBe("polite");
    expect(
      container
        .querySelector("[data-list-slow-read]")
        ?.getAttribute("aria-live")
    ).toBe("polite");
    expect(container.textContent?.split(SLOW_READ_TEXT)).toHaveLength(3);
  });

  it("sem vaga do total, não há frase em posição nenhuma", () => {
    const { container } = mount(
      <ListBlock
        skeleton={<span>forma</span>}
        state="loading"
        title="Produtos"
      />
    );
    advance(3000);
    expect(container.textContent).not.toContain(SLOW_READ_TEXT);
    expect(container.querySelector("[data-list-slow-read]")).toBeNull();
  });

  it("com ação e sem count, a frase aparece nas duas posições", () => {
    const { container } = mount(
      <ListBlock
        action={<button type="button">Exportar</button>}
        skeleton={<span>forma</span>}
        state="loading"
        title="Produtos"
      />
    );
    advance(3000);
    expect(countText(container)).toBe(SLOW_READ_TEXT);
    expect(lineText(container)).toBe(SLOW_READ_TEXT);
  });
});
