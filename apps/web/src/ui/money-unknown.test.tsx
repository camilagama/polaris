// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

const { Money } = await import("./money");

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let host: HTMLElement | undefined;
let root: Root | undefined;

const render = (text: string | null) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(<Money size="lg" text={text} />);
  });
  return host;
};

/** The text of `drawn` without the subtrees that match `selector`. */
const textWithout = (drawn: HTMLElement, selector: string) => {
  const copy = drawn.cloneNode(true) as HTMLElement;
  for (const left of copy.querySelectorAll(selector)) {
    left.remove();
  }
  return copy.textContent;
};

const unmount = () => {
  act(() => root?.unmount());
  host?.remove();
  host = undefined;
  root = undefined;
};

afterEach(unmount);

describe("Money de valor desconhecido", () => {
  it.each([
    ["à mostra", false],
    ["escondidos", true],
  ])(
    "com os valores %s, a tela mostra o travessão e o leitor de tela ouve só 'sem valor'",
    (_name, hidden) => {
      state.hidden = hidden;
      const drawn = render(null);
      expect(textWithout(drawn, ".sr-only")).toBe("—");
      expect(textWithout(drawn, '[aria-hidden="true"]')).toBe("sem valor");
    }
  );

  it("com os valores escondidos, um valor conhecido vira 'valor escondido'", () => {
    state.hidden = true;
    const drawn = render("R$ 1,00");
    expect(textWithout(drawn, '[aria-hidden="true"]')).toBe("valor escondido");
  });
});
