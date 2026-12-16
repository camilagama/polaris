// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReadErrorNotice } from "./read-error-notice";

const SENTENCE = "Não foi possível carregar a lista.";
const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function mount(onRetry: () => void) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const show = (busy: boolean) => {
    act(() => {
      root.render(
        <ReadErrorNotice busy={busy} message={SENTENCE} onRetry={onRetry} />
      );
    });
  };
  show(false);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const button = () => {
    const found = host.querySelector("button");
    if (!found) {
      throw new Error("Tentar novamente não foi desenhado");
    }
    return found;
  };
  return { button, show };
}

describe("ReadErrorNotice: Tentar novamente guarda o foco enquanto lê", () => {
  it("com a leitura em curso o botão é aria-disabled, nunca disabled, e segue com o foco", () => {
    const { button, show } = mount(vi.fn());
    const before = button();
    act(() => before.focus());
    expect(document.activeElement).toBe(before);

    show(true);

    expect(button()).toBe(before);
    expect(before.getAttribute("aria-disabled")).toBe("true");
    expect(before.disabled).toBe(false);
    expect(document.activeElement).toBe(before);
  });

  it("um segundo toque não lê de novo (o Enter de um botão vira o mesmo clique)", () => {
    const onRetry = vi.fn();
    const { button, show } = mount(onRetry);
    act(() => button().click());
    expect(onRetry).toHaveBeenCalledTimes(1);

    show(true);
    act(() => button().click());
    act(() => button().click());

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("se a leitura falha de novo, o foco continua no mesmo botão, já ligado", () => {
    const onRetry = vi.fn();
    const { button, show } = mount(onRetry);
    const before = button();
    act(() => before.focus());
    show(true);

    show(false);

    expect(button()).toBe(before);
    expect(document.activeElement).toBe(before);
    expect(before.hasAttribute("aria-disabled")).toBe(false);
    act(() => button().click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("sem leitura em curso o botão não leva aria-disabled nem disabled", () => {
    const { button } = mount(vi.fn());
    expect(button().hasAttribute("aria-disabled")).toBe(false);
    expect(button().disabled).toBe(false);
  });
});
