// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupTextarea,
} from "./input-group";

const mounted: (() => void)[] = [];

function mount(element: ReactElement) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(element));
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return {
    host,
    rerender: (next: ReactElement) => act(() => root.render(next)),
  };
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function find<T extends HTMLElement>(host: HTMLElement, selector: string): T {
  const element = host.querySelector<T>(selector);
  if (!element) {
    throw new Error(`nada em ${selector}`);
  }
  return element;
}

/** The band around the control: what a finger above or below the text lands on. */
function bandOf(control: HTMLElement): HTMLElement {
  if (!control.parentElement) {
    throw new Error("o controle está fora do grupo");
  }
  return control.parentElement;
}

const click = (element: HTMLElement) => act(() => element.click());

const price = (onClick?: () => void) => (
  <InputGroup onClick={onClick}>
    <InputGroupAddon>R$</InputGroupAddon>
    <InputGroupInput aria-label="Preço" />
  </InputGroup>
);

describe("InputGroup", () => {
  it("o toque na faixa de um campo de valor leva o foco ao texto, não ao R$", () => {
    const { host } = mount(
      <>
        <InputGroup>
          <InputGroupInput aria-label="Nome" />
        </InputGroup>
        {price()}
      </>
    );
    const input = find<HTMLInputElement>(host, "input[aria-label='Preço']");
    click(bandOf(input));
    expect(document.activeElement).toBe(input);
  });

  it("o toque na faixa de um campo de várias linhas leva o foco ao texto", () => {
    const { host } = mount(
      <InputGroup>
        <InputGroupTextarea aria-label="Observação" />
      </InputGroup>
    );
    const area = find<HTMLTextAreaElement>(host, "textarea");
    click(bandOf(area));
    expect(document.activeElement).toBe(area);
  });

  it("o clique num botão de dentro do campo não tira o foco dele", () => {
    const { host } = mount(
      <InputGroup>
        <InputGroupInput aria-label="Senha" />
        <button type="button">Mostrar senha</button>
      </InputGroup>
    );
    const button = find<HTMLButtonElement>(host, "button");
    act(() => button.focus());
    click(button);
    expect(document.activeElement).toBe(button);
  });

  it("chama o onClick de quem usa, sempre o do último desenho", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { host, rerender } = mount(price(first));
    const band = bandOf(find(host, "input"));
    click(band);
    expect(first).toHaveBeenCalledTimes(1);
    rerender(price(second));
    click(band);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
  });

  it("o R$ ao lado do valor continua na leitura de tela", () => {
    const { host } = mount(price());
    const addon = [...host.querySelectorAll("div")].find(
      (element) => element.textContent === "R$" && element.children.length === 0
    );
    expect(addon).toBeDefined();
    expect(
      addon?.closest("[aria-hidden='true'], [hidden], [inert]")
    ).toBeNull();
  });
});
