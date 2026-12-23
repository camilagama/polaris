// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLeavingClick } from "./use-leaving-click";

vi.mock("@/ui/dialog-history", () => ({
  dialogEntries: () => ({ afterSteps: (run: () => void) => run() }),
}));

function Link({ leave }: { leave: (() => void) | undefined }) {
  const onClick = useLeavingClick(leave, () => undefined);
  return createElement("a", { href: "/destino", onClick }, "ir");
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useLeavingClick com o fechamento trocado depois do primeiro render", () => {
  it("fecha com o mais recente: o menu que só existe depois de a janela estreitar", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const closeMenu = vi.fn();
    act(() => root.render(createElement(Link, { leave: undefined })));
    act(() => root.render(createElement(Link, { leave: closeMenu })));

    act(() => {
      host.querySelector("a")?.click();
    });

    expect(closeMenu).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    host.remove();
  });
});
