// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useScreenTab } from "./screen-tabs";

const SETTINGS_TABS = [
  "formas-de-receber",
  "catalogo-publico",
  "assinatura",
  "seus-dados",
] as const;

const ALL_LINKS =
  "meta=nova&novo=1&produto=p1&retorno=ok&ver=x&busca=ana" as const;

const TAB_LINKS = "novo=1&produto=p1&retorno=ok&ver=x&busca=ana" as const;

function openAt(address: string) {
  window.history.replaceState({}, "", address);
}

function spyOnHistory() {
  return {
    pushState: vi.spyOn(window.history, "pushState"),
    replaceState: vi.spyOn(window.history, "replaceState"),
  };
}

beforeEach(() => {
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("useScreenTab", () => {
  it("opens the tab the address names, when this person has it, and leaves the address alone", () => {
    openAt("/configuracoes?aba=assinatura");
    const { length } = window.history;
    const history = spyOnHistory();

    const { result } = renderHook(() =>
      useScreenTab("settings", SETTINGS_TABS)
    );

    expect(result.current[0]).toBe("assinatura");
    expect(window.location.search).toBe("?aba=assinatura");
    expect(window.history.length).toBe(length);
    expect(history.pushState).not.toHaveBeenCalled();
    expect(history.replaceState).not.toHaveBeenCalled();
  });

  it("opens the first tab this person has when the address names one they do not have, and says so in place", () => {
    openAt("/configuracoes?aba=catalogo-publico");
    const { length } = window.history;
    const history = spyOnHistory();

    const { result } = renderHook(() =>
      useScreenTab("settings", [
        "formas-de-receber",
        "assinatura",
        "seus-dados",
      ])
    );

    expect(result.current[0]).toBe("formas-de-receber");
    expect(window.location.search).toBe("");
    expect(window.history.length).toBe(length);
    expect(history.pushState).not.toHaveBeenCalled();
    expect(history.replaceState).toHaveBeenCalledTimes(1);
  });

  it("writes the first tab as aba when explicit", () => {
    openAt("/configuracoes?aba=catalogo-publico");
    const { length } = window.history;

    const { result } = renderHook(() =>
      useScreenTab(
        "settings",
        ["formas-de-receber", "assinatura", "seus-dados"],
        { explicit: true }
      )
    );

    expect(result.current[0]).toBe("formas-de-receber");
    expect(window.location.search).toBe("?aba=formas-de-receber");
    expect(window.history.length).toBe(length);
  });

  it("opens the first tab for a value that is no tab and keeps the rest of the address", () => {
    openAt("/configuracoes?aba=xyz&busca=ana");
    const { length } = window.history;

    const { result } = renderHook(() =>
      useScreenTab("settings", SETTINGS_TABS)
    );

    expect(result.current[0]).toBe("formas-de-receber");
    expect(window.location.search).toBe("?busca=ana");
    expect(window.history.length).toBe(length);
  });

  it("does not rewrite the address while the list of tabs is open (idle)", () => {
    openAt("/configuracoes?aba=xyz");
    const history = spyOnHistory();

    const { result } = renderHook(() =>
      useScreenTab("settings", SETTINGS_TABS, { idle: true })
    );

    expect(result.current[0]).toBe("formas-de-receber");
    expect(window.location.search).toBe("?aba=xyz");
    expect(history.replaceState).not.toHaveBeenCalled();
    expect(history.pushState).not.toHaveBeenCalled();
  });

  it("opens Metas when the address asks for meta=nova, which wins over aba, with no rewrite", () => {
    openAt("/resultado?aba=resultado&meta=nova");
    const history = spyOnHistory();

    const { result } = renderHook(() =>
      useScreenTab("dashboard", ["resultado", "metas"])
    );

    expect(result.current[0]).toBe("metas");
    expect(window.location.search).toBe("?aba=resultado&meta=nova");
    expect(history.replaceState).not.toHaveBeenCalled();
    expect(history.pushState).not.toHaveBeenCalled();
  });

  it("drops the links that opened something in the tab that was open when changing tabs, in place", () => {
    openAt(`/resultado?aba=resultado&${TAB_LINKS}`);
    const { length } = window.history;
    const history = spyOnHistory();

    const { result } = renderHook(() =>
      useScreenTab("dashboard", ["resultado", "metas"])
    );
    expect(result.current[0]).toBe("resultado");
    expect(window.location.search).toBe(`?aba=resultado&${TAB_LINKS}`);

    act(() => {
      result.current[1]("metas");
    });

    expect(window.location.search).toBe("?aba=metas&busca=ana");
    expect(result.current[0]).toBe("metas");
    expect(window.history.length).toBe(length);
    expect(history.pushState).not.toHaveBeenCalled();
  });

  it("writes no aba when changing to the first tab of the screen", () => {
    openAt(`/resultado?aba=metas&${ALL_LINKS}`);
    const { length } = window.history;

    const { result } = renderHook(() =>
      useScreenTab("dashboard", ["resultado", "metas"])
    );

    act(() => {
      result.current[1]("resultado");
    });

    expect(window.location.search).toBe("?busca=ana");
    expect(result.current[0]).toBe("resultado");
    expect(window.history.length).toBe(length);
  });

  it("keeps aba for the first tab when changing tabs with explicit", () => {
    openAt(`/resultado?aba=metas&${ALL_LINKS}`);
    const { length } = window.history;

    const { result } = renderHook(() =>
      useScreenTab("dashboard", ["resultado", "metas"], { explicit: true })
    );

    act(() => {
      result.current[1]("resultado");
    });

    expect(window.location.search).toBe("?aba=resultado&busca=ana");
    expect(result.current[0]).toBe("resultado");
    expect(window.history.length).toBe(length);
  });
});
