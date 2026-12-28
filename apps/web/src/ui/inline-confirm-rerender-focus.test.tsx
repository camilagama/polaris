// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InlineConfirm } from "@/ui/inline-confirm";

const mounted: (() => void)[] = [];
const noop = () => undefined;
const findOpener = () => null;

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

// Macrotask: a focus change the box defers on a render has run by then.
async function settle() {
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  });
}

async function openBox(busy: boolean) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const outside = document.createElement("button");
  document.body.append(host, outside);
  const root = createRoot(host);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
    outside.remove();
  });
  const render = (sentence: string) => {
    act(() => {
      root.render(
        <InlineConfirm
          action="remoção"
          busy={busy}
          confirmLabel="Remover cliente"
          keepLabel="Manter cliente"
          object="Ana Lima"
          onConfirm={noop}
          onKeep={noop}
          opener={findOpener}
        >
          {sentence}
        </InlineConfirm>
      );
    });
  };
  render("Remover tira a ficha da lista.");
  const box = host.querySelector<HTMLElement>('[role="group"]');
  // A busy box takes the focus at once, with the deferred focus of the opening still to run.
  await settle();
  await vi.waitFor(() => expect(document.activeElement).toBe(box));
  return { host, outside, render };
}

describe("InlineConfirm, the screen draws again while the box is open", () => {
  it("leaves the focus on the answer the person had reached", async () => {
    const { host, render } = await openBox(false);
    const keeping = host.querySelector("button");
    expect(keeping?.textContent).toBe("Manter cliente");
    act(() => keeping?.focus());

    render("Remover tira a ficha da lista. Não dá para desfazer.");
    await settle();

    expect(document.activeElement).toBe(keeping);
  });

  it("leaves the focus outside the box while the command runs", async () => {
    const { outside, render } = await openBox(true);
    act(() => outside.focus());

    render("Remover tira a ficha da lista. Não dá para desfazer.");
    await settle();

    expect(document.activeElement).toBe(outside);
  });
});
