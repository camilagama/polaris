// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListBlock } from "./list-block";

/**
 * Where the count of a list sits on a phone: beside the title it ends on the vertical of the "…" of the rows, and
 * under the title it starts where the title starts. The measure is made in code, and happy-dom has no layout, so the
 * boxes are given here: the title ends at 20 px of height, the count box ends at 300 px and is 112 px wide, its text
 * is 60 px wide, and the rightmost dot of the row menu ends at 288 px.
 */
let countTop = 0;

const box = (left: number, top: number, width: number, height: number) =>
  new DOMRect(left, top, width, height);

let unmount: (() => void) | null = null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  countTop = 0;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(340);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function rect(this: Element) {
      if (this.hasAttribute("data-list-count")) {
        return box(188, countTop, 112, 20);
      }
      const dot = this.getAttribute("data-dot");
      if (dot !== null) {
        return box(Number(dot) - 4, 60, 4, 4);
      }
      return box(0, 0, 100, 20);
    }
  );
  vi.spyOn(Range.prototype, "getBoundingClientRect").mockReturnValue(
    box(0, 0, 60, 20)
  );
});

afterEach(() => {
  unmount?.();
  unmount = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function mount(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(node));
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  return {
    host,
    rerender: (next: ReactNode) => act(() => root.render(next)),
  };
}

/** The "…" of a row as the icon draws it: the middle dot first, the left one last. */
const rowWithMenu = (
  <ListBlock.Row>
    <button aria-haspopup="menu" type="button">
      <svg aria-hidden="true">
        <circle data-dot="282" />
        <circle data-dot="288" />
        <circle data-dot="276" />
      </svg>
    </button>
  </ListBlock.Row>
);

const ready = (
  <ListBlock count="2 produtos" state="rows" title="Produtos">
    {rowWithMenu}
  </ListBlock>
);

function count(host: HTMLElement) {
  const element = host.querySelector<HTMLElement>("[data-list-count]");
  if (!element) {
    throw new Error("a contagem não foi desenhada");
  }
  return {
    alignedRight: element.classList.contains("max-md:text-right"),
    inset: element.style.getPropertyValue("--count-inset"),
  };
}

describe("ListBlock: onde a contagem fica no celular", () => {
  it("ao lado do título, para onde terminam os três pontos das linhas", () => {
    const { host } = mount(ready);
    expect(count(host)).toEqual({ alignedRight: true, inset: "12px" });
  });

  it("debaixo do título, começa onde o título começa", () => {
    countTop = 24;
    const { host } = mount(ready);
    expect(count(host).alignedRight).toBe(false);
  });

  it("mede de novo quando as linhas chegam depois do carregamento", () => {
    const view = mount(
      <ListBlock
        count=""
        skeleton={<span>forma</span>}
        state="loading"
        title="Produtos"
      />
    );
    expect(count(view.host).inset).toBe("0px");
    view.rerender(ready);
    expect(count(view.host).inset).toBe("12px");
  });
});
