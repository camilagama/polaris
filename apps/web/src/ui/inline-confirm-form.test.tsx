// @vitest-environment happy-dom
import { act, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InlineConfirm } from "@/ui/inline-confirm";

const mounted: (() => void)[] = [];
const findOpener = () => null;

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function openInForm() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
  const onConfirm = vi.fn();
  const onKeep = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  act(() => {
    root.render(
      <form onSubmit={onSubmit}>
        <InlineConfirm
          action="remoção"
          confirmLabel="Remover item"
          keepLabel="Manter item"
          object="Camiseta"
          onConfirm={onConfirm}
          onKeep={onKeep}
          opener={findOpener}
        >
          Remover este item tira a quantidade e os preços digitados da venda.
        </InlineConfirm>
        <button type="submit">Confirmar venda</button>
      </form>
    );
  });
  const click = (label: string) => {
    const button = Array.from(host.querySelectorAll("button")).find(
      (candidate) => candidate.textContent === label
    );
    if (!button) {
      throw new Error(`the button "${label}" was not drawn`);
    }
    act(() => button.click());
  };
  return { click, onConfirm, onKeep, onSubmit };
}

describe("InlineConfirm inside a form, as in the sale being written", () => {
  it("sits in a form that a submit button does send", () => {
    const { click, onSubmit } = openInForm();
    click("Confirmar venda");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("keeping answers the question without sending the form", () => {
    const { click, onKeep, onSubmit } = openInForm();
    click("Manter item");
    expect(onKeep).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("confirming answers the question without sending the form", () => {
    const { click, onConfirm, onSubmit } = openInForm();
    click("Remover item");
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
