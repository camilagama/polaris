// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useExpenseView } from "./expense-view";

function openAt(address: string) {
  window.history.replaceState({}, "", address);
}

beforeEach(() => {
  openAt("/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  openAt("/");
});

describe("useExpenseView: a parte aberta pelo endereço", () => {
  it("sem ver abre Lançamentos e não mexe no endereço", () => {
    openAt("/despesas?aba=despesas");
    const { length } = window.history;
    const replaceState = vi.spyOn(window.history, "replaceState");

    const { result } = renderHook(() => useExpenseView());

    expect(result.current[0]).toBe("lancamentos");
    expect(window.location.search).toBe("?aba=despesas");
    expect(window.history.length).toBe(length);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("um ver que é parte abre essa parte e não mexe no endereço", () => {
    openAt("/despesas?ver=recorrentes");
    const { length } = window.history;
    const replaceState = vi.spyOn(window.history, "replaceState");

    const { result } = renderHook(() => useExpenseView());

    expect(result.current[0]).toBe("recorrentes");
    expect(window.location.search).toBe("?ver=recorrentes");
    expect(window.history.length).toBe(length);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("um ver que é Lançamentos explícito fica como está, sem reescrita", () => {
    openAt("/despesas?ver=lancamentos");
    const { length } = window.history;
    const replaceState = vi.spyOn(window.history, "replaceState");

    const { result } = renderHook(() => useExpenseView());

    expect(result.current[0]).toBe("lancamentos");
    expect(window.location.search).toBe("?ver=lancamentos");
    expect(window.history.length).toBe(length);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("um valor que não é parte abre Lançamentos e corrige o endereço no lugar, sem passo no histórico", () => {
    openAt("/despesas?aba=despesas&ver=xyz");
    const { length } = window.history;
    const pushState = vi.spyOn(window.history, "pushState");

    const { result } = renderHook(() => useExpenseView());

    expect(result.current[0]).toBe("lancamentos");
    expect(window.location.search).toBe("?aba=despesas");
    expect(window.location.pathname).toBe("/despesas");
    expect(window.history.length).toBe(length);
    expect(pushState).not.toHaveBeenCalled();
  });
});

describe("useExpenseView: select", () => {
  it("uma parte escreve o ver no lugar e Lançamentos o tira", () => {
    openAt("/despesas?aba=despesas");
    const { length } = window.history;
    const pushState = vi.spyOn(window.history, "pushState");
    const { result } = renderHook(() => useExpenseView());

    act(() => {
      result.current[1]("categorias");
    });

    expect(window.location.search).toBe("?aba=despesas&ver=categorias");
    expect(result.current[0]).toBe("categorias");

    act(() => {
      result.current[1]("lancamentos");
    });

    expect(window.location.search).toBe("?aba=despesas");
    expect(result.current[0]).toBe("lancamentos");
    expect(window.history.length).toBe(length);
    expect(pushState).not.toHaveBeenCalled();
  });

  it("um valor que não é parte não muda o endereço nem a parte", () => {
    openAt("/despesas?aba=despesas&ver=recorrentes");
    const { length } = window.history;
    const replaceState = vi.spyOn(window.history, "replaceState");
    const { result } = renderHook(() => useExpenseView());

    act(() => {
      result.current[1]("xyz");
      result.current[1](42);
    });

    expect(window.location.search).toBe("?aba=despesas&ver=recorrentes");
    expect(result.current[0]).toBe("recorrentes");
    expect(window.history.length).toBe(length);
    expect(replaceState).not.toHaveBeenCalled();
  });
});
