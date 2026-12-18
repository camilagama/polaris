// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KeptHeight } from "./home-parts";

let height = 0;
let original: PropertyDescriptor | undefined;

beforeEach(() => {
  height = 0;
  original = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight"
  );
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => height,
  });
});

afterEach(() => {
  cleanup();
  if (original) {
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", original);
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, "offsetHeight");
  }
});

function block(keep: boolean, measure: boolean, className?: string): ReactNode {
  return (
    <KeptHeight
      {...(className === undefined ? {} : { className })}
      keep={keep}
      measure={measure}
    >
      <p>conteúdo</p>
    </KeptHeight>
  );
}

function box(container: HTMLElement): HTMLElement {
  const element = container.firstElementChild;
  if (!(element instanceof HTMLElement)) {
    throw new Error("KeptHeight não desenhou o contêiner");
  }
  return element;
}

describe("KeptHeight", () => {
  it("guarda a altura medida sem keep e a impõe como minHeight quando passa a manter", () => {
    height = 240;
    const { container, rerender } = render(block(false, true));
    expect(box(container).style.minHeight).toBe("");

    height = 90;
    rerender(block(true, true));

    expect(box(container).style.minHeight).toBe("240px");
  });

  it("enquanto mantém, o bloco não mede de novo: a altura guardada só muda ao sair e voltar a manter", () => {
    height = 240;
    const { container, rerender } = render(block(false, true));
    height = 90;
    rerender(block(true, true));
    expect(box(container).style.minHeight).toBe("240px");

    height = 300;
    rerender(block(true, true));
    expect(box(container).style.minHeight).toBe("240px");

    height = 120;
    rerender(block(false, true));
    rerender(block(true, true));
    expect(box(container).style.minHeight).toBe("120px");
  });

  it("sem measure, nada é medido e o bloco não impõe altura ao manter", () => {
    height = 240;
    const { container, rerender } = render(block(false, false));

    rerender(block(true, false));

    expect(box(container).style.minHeight).toBe("");
  });

  it("sem nenhuma medida, ou com altura 0, não impõe minHeight (nunca 0px)", () => {
    const first = render(block(true, true));
    expect(box(first.container).style.minHeight).toBe("");
    first.unmount();

    height = 0;
    const { container, rerender } = render(block(false, true));
    rerender(block(true, true));

    expect(box(container).style.minHeight).toBe("");
  });

  it("sem keep, não impõe altura nenhuma, mesmo com uma altura já guardada", () => {
    height = 240;
    const { container, rerender } = render(block(false, true));
    rerender(block(true, true));
    expect(box(container).style.minHeight).toBe("240px");

    rerender(block(false, true));

    expect(box(container).style.minHeight).toBe("");
  });

  it("sem className, a caixa é só grid", () => {
    const { container } = render(block(false, true));

    expect(Array.from(box(container).classList)).toEqual(["grid"]);
  });

  it("com className, a caixa leva as classes dadas e guarda a altura do mesmo jeito", () => {
    height = 240;
    const { container, rerender } = render(block(false, true, "grid min-w-0"));
    expect(Array.from(box(container).classList)).toEqual(["grid", "min-w-0"]);

    height = 90;
    rerender(block(true, true, "grid min-w-0"));

    expect(Array.from(box(container).classList)).toEqual(["grid", "min-w-0"]);
    expect(box(container).style.minHeight).toBe("240px");
  });
});
