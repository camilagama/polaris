// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { navigateInApp, useAddress } from "./address";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
});

describe("opening another screen of the app", () => {
  it("shows the screen of the new address at once", () => {
    const { result } = renderHook(() => useAddress());

    act(() => navigateInApp("/vendas?aba=historico"));

    expect(result.current).toEqual({
      pathname: "/vendas",
      search: "?aba=historico",
    });
  });

  it("adds a step to the history, so voltar comes back to the screen before", () => {
    const steps = window.history.length;

    act(() => navigateInApp("/vendas"));

    expect(window.history.length).toBe(steps + 1);
  });

  it("opens at the top, with the focus on the content", () => {
    const scrollTo = vi
      .spyOn(window, "scrollTo")
      .mockImplementation(() => undefined);
    document.body.innerHTML = '<a href="/x">x</a><main id="conteudo"></main>';
    const content = document.getElementById("conteudo") as HTMLElement;
    content.tabIndex = -1;
    document.querySelector("a")?.focus();

    act(() => {
      navigateInApp("/vendas");
      vi.runAllTimers();
    });

    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    expect(document.activeElement).toBe(content);
  });
});

describe("the browser's own steps", () => {
  it("shows the screen of the address voltar brought", () => {
    const { result } = renderHook(() => useAddress());

    act(() => {
      window.history.replaceState(null, "", "/estoque");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(result.current.pathname).toBe("/estoque");
  });
});
