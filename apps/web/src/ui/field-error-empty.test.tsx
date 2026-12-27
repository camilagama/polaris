// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { FieldError } from "@/ui/field";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let host: HTMLElement | undefined;
let root: Root | undefined;

const render = (message: ReactNode) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(<FieldError>{message}</FieldError>);
  });
  return host;
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = undefined;
  root = undefined;
});

describe("FieldError sem mensagem", () => {
  // há tela que escreve `{condição ? texto : null}` dentro da peça; false e texto vazio são o mesmo "sem mensagem"
  it.each([
    ["null", null],
    ["false", false],
    ["texto vazio", ""],
  ])("com %s não desenha aviso nem ícone", (_name, message) => {
    const drawn = render(message);
    expect(drawn.querySelector('[role="alert"]')).toBeNull();
    expect(drawn.querySelector("svg")).toBeNull();
    expect(drawn.childElementCount).toBe(0);
  });
});
