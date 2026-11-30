// @vitest-environment happy-dom
import { act, createRef, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { buttonVariants } from "./button";
import { DropdownMenuItem } from "./dropdown-menu";
import { RowMenu } from "./row-menu";

const LABEL = "Mais ações para Camiseta azul";

const mounted: (() => void)[] = [];

function mount(element: ReactElement) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const trigger = host.querySelector("button");
  if (!trigger) {
    throw new Error("the menu did not draw its trigger");
  }
  return trigger;
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

describe("RowMenu", () => {
  it("o gatilho é o botão ghost de ícone com o nome da linha e o ícone decorativo", () => {
    const trigger = mount(
      <RowMenu label={LABEL}>
        <DropdownMenuItem>Editar</DropdownMenuItem>
      </RowMenu>
    );
    expect(trigger.getAttribute("aria-label")).toBe(LABEL);
    for (const token of buttonVariants({
      size: "icon",
      variant: "ghost",
    }).split(" ")) {
      expect(trigger.className).toContain(token);
    }
    expect(trigger.className).toContain("size-ctl-md");
    expect(trigger.hasAttribute("disabled")).toBe(false);
    expect(trigger.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true"
    );
  });

  it("disabled desliga o gatilho", () => {
    const trigger = mount(
      <RowMenu disabled label={LABEL}>
        <DropdownMenuItem>Editar</DropdownMenuItem>
      </RowMenu>
    );
    expect(trigger.hasAttribute("disabled")).toBe(true);
  });

  it("triggerProps chega ao botão: o data- e o ref, sem trocar o nome", () => {
    const ref = createRef<HTMLButtonElement>();
    const trigger = mount(
      <RowMenu label={LABEL} triggerProps={{ "data-customer-menu": "", ref }}>
        <DropdownMenuItem>Editar</DropdownMenuItem>
      </RowMenu>
    );
    expect(trigger.hasAttribute("data-customer-menu")).toBe(true);
    expect(trigger.getAttribute("aria-label")).toBe(LABEL);
    expect(ref.current).toBe(trigger);
  });

  it("o conteúdo abre alinhado ao fim, com min-w-44, e traz os itens da tela", () => {
    const trigger = mount(
      <RowMenu label={LABEL}>
        <DropdownMenuItem>Editar</DropdownMenuItem>
        <DropdownMenuItem>Arquivar</DropdownMenuItem>
      </RowMenu>
    );
    act(() => {
      trigger.click();
    });
    const menu = document.body.querySelector('[role="menu"]');
    expect(menu?.className).toContain("min-w-44");
    expect(
      [...document.body.querySelectorAll('[role="menuitem"]')].map(
        (item) => item.textContent
      )
    ).toEqual(["Editar", "Arquivar"]);
    expect(menu?.closest("[data-align]")?.getAttribute("data-align")).toBe(
      "end"
    );
  });
});
