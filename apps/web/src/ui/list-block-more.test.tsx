// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLOW_READ_TEXT } from "../lib/read-wait-text";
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

describe("ListBlock: a frase de espera na vaga do total", () => {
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

  it("a vaga fica vazia por 3 s em loading e depois diz a frase", () => {
    const { container } = mount(loading);
    expect(countText(container)).toBe("");
    advance(2999);
    expect(countText(container)).toBe("");
    advance(1);
    expect(countText(container)).toBe(SLOW_READ_TEXT);
  });

  it("a frase some quando a lista deixa de carregar, e a espera seguinte conta 3 s de novo", () => {
    const view = mount(loading);
    advance(3000);
    expect(countText(view.container)).toBe(SLOW_READ_TEXT);

    view.rerender(ready);
    expect(countText(view.container)).toBe("2 produtos");
    expect(view.container.textContent).not.toContain(SLOW_READ_TEXT);

    view.rerender(loading);
    expect(countText(view.container)).toBe("");
    advance(2999);
    expect(countText(view.container)).toBe("");
    advance(1);
    expect(countText(view.container)).toBe(SLOW_READ_TEXT);
  });

  it("a frase é falada uma vez, pela vaga: o status do painel continua dizendo só Carregando…", () => {
    const { container } = mount(loading);
    advance(3000);
    const statuses = [...container.querySelectorAll('[role="status"]')];
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toBe("Carregando…");
    const count = container.querySelector("[data-list-count]");
    expect(count?.getAttribute("aria-live")).toBe("polite");
    expect(count?.textContent).toBe(SLOW_READ_TEXT);
    expect(container.textContent?.split(SLOW_READ_TEXT)).toHaveLength(2);
  });

  it("sem vaga do total, não há frase", () => {
    const { container } = mount(
      <ListBlock
        skeleton={<span>forma</span>}
        state="loading"
        title="Produtos"
      />
    );
    advance(3000);
    expect(container.textContent).not.toContain(SLOW_READ_TEXT);
  });

  it("com ação e sem count, a frase aparece na vaga ao lado da ação", () => {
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
  });
});
