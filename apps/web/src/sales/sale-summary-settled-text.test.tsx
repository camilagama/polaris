// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { useSettledText } = await import("./sale-summary-panel");

const mounted: HTMLInputElement[] = [];

function focusedField(id: string): HTMLInputElement {
  const input = document.createElement("input");
  input.id = id;
  document.body.append(input);
  mounted.push(input);
  input.focus();
  expect(document.activeElement).toBe(input);
  return input;
}

function mount(initial: string) {
  const hook = renderHook(({ text }) => useSettledText(text), {
    initialProps: { text: initial },
  });
  return {
    change(text: string) {
      hook.rerender({ text });
    },
    value: () => hook.result.current,
  };
}

afterEach(() => {
  cleanup();
  for (const input of mounted.splice(0)) {
    input.blur();
    input.remove();
  }
});

describe("useSettledText: a região viva espera o foco sair do campo de valor", () => {
  it("sem foco num campo de valor da parte, a mudança do texto aparece na hora", () => {
    const view = mount("A");
    expect(view.value()).toBe("A");
    view.change("B");
    expect(view.value()).toBe("B");
  });

  it.each(["sale-part-3-amount", "sale-amount"])(
    "com o foco em outro campo (%s), a mudança do texto aparece na hora",
    (id) => {
      focusedField(id);
      const view = mount("A");
      expect(view.value()).toBe("A");
      view.change("B");
      expect(view.value()).toBe("B");
    }
  );

  it.each(["sale-part-1-amount", "sale-part-2-amount"])(
    "digitando em %s, o valor espera o foco sair do campo",
    (id) => {
      const input = focusedField(id);
      const view = mount("A");
      view.change("B");
      expect(view.value()).toBe("A");
      act(() => input.blur());
      expect(view.value()).toBe("B");
    }
  );

  it("várias mudanças digitando: o valor continua o primeiro e, ao sair o foco, vira o último", () => {
    const input = focusedField("sale-part-1-amount");
    const view = mount("A");
    view.change("B");
    view.change("C");
    expect(view.value()).toBe("A");
    act(() => input.blur());
    expect(view.value()).toBe("C");
  });

  it("uma vez só: depois de o foco sair e o valor assentar, a mudança seguinte fora do campo aparece na hora", () => {
    const input = focusedField("sale-part-2-amount");
    const view = mount("A");
    view.change("B");
    act(() => input.blur());
    expect(view.value()).toBe("B");
    view.change("C");
    expect(view.value()).toBe("C");
    view.change("D");
    expect(view.value()).toBe("D");
  });
});
