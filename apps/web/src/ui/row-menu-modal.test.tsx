// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DropdownMenuItem } from "./dropdown-menu";
import { RowMenu } from "./row-menu";

const mounted: (() => void)[] = [];

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <RowMenu label="Mais ações para Camiseta azul">
        <DropdownMenuItem>Editar</DropdownMenuItem>
      </RowMenu>
    );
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

describe("RowMenu aberto", () => {
  it("a página de trás não rola enquanto o menu está aberto e volta a rolar quando ele fecha", async () => {
    const trigger = mount();
    expect(document.body.style.overflowY).not.toBe("hidden");

    act(() => {
      trigger.click();
    });
    await vi.waitFor(() =>
      expect(document.body.style.overflowY).toBe("hidden")
    );

    act(() => {
      document.body.querySelector<HTMLElement>('[role="menuitem"]')?.click();
    });
    await vi.waitFor(() =>
      expect(document.body.style.overflowY).not.toBe("hidden")
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });
});
