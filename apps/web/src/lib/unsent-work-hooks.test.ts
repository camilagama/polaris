// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  hasUnsentWork,
  UnsentWorkScope,
  useHasUnsentWork,
  useHoldSwap,
  useUnsentWorkScope,
} from "./unsent-work";

beforeEach(() => {
  expect(hasUnsentWork()).toBe(false);
});

afterEach(() => {
  cleanup();
});

describe("useHoldSwap declara e limpa", () => {
  it("marca o trabalho não enviado enquanto a tela diz que está suja", () => {
    const screen = renderHook(({ dirty }) => useHoldSwap(dirty), {
      initialProps: { dirty: true },
    });
    expect(hasUnsentWork()).toBe(true);

    screen.rerender({ dirty: false });
    expect(hasUnsentWork()).toBe(false);

    screen.rerender({ dirty: true });
    expect(hasUnsentWork()).toBe(true);
  });

  it("não marca nada quando a tela começa limpa", () => {
    renderHook(() => useHoldSwap(false));
    expect(hasUnsentWork()).toBe(false);
  });

  it("limpa ao desmontar a tela", () => {
    const screen = renderHook(() => useHoldSwap(true));
    expect(hasUnsentWork()).toBe(true);

    screen.unmount();
    expect(hasUnsentWork()).toBe(false);
  });
});

describe("duas telas contam separado", () => {
  it("sair de uma tela mantém a marca da outra até a última sair", () => {
    const first = renderHook(() => useHoldSwap(true));
    const second = renderHook(() => useHoldSwap(true));
    expect(hasUnsentWork()).toBe(true);

    first.unmount();
    expect(hasUnsentWork()).toBe(true);

    second.unmount();
    expect(hasUnsentWork()).toBe(false);
  });
});

describe("useHasUnsentWork acompanha a página", () => {
  it("vira verdadeiro quando outra árvore declara e falso quando ela sai", () => {
    const notice = renderHook(() => useHasUnsentWork());
    expect(notice.result.current).toBe(false);

    let screen: ReturnType<typeof renderHook> | undefined;
    act(() => {
      screen = renderHook(() => useHoldSwap(true));
    });
    expect(notice.result.current).toBe(true);

    act(() => {
      screen?.unmount();
    });
    expect(notice.result.current).toBe(false);
  });
});

describe("o escopo diz se alguma forma dentro dele está suja", () => {
  it("conta por fonte: só fica falso quando a última fonte limpa", () => {
    const scope = renderHook(() => useUnsentWorkScope());
    const [report, initialDirty] = scope.result.current;
    expect(initialDirty).toBe(false);

    act(() => report("a", true));
    expect(scope.result.current[1]).toBe(true);

    act(() => report("b", true));
    act(() => report("a", false));
    expect(scope.result.current[1]).toBe(true);

    act(() => report("b", false));
    expect(scope.result.current[1]).toBe(false);
  });

  it("ignora a limpeza de uma fonte que nunca foi declarada", () => {
    const scope = renderHook(() => useUnsentWorkScope());
    const before = scope.result.current;

    act(() => before[0]("x", false));
    scope.rerender();

    expect(scope.result.current[1]).toBe(false);
    expect(scope.result.current[0]).toBe(before[0]);
    expect(scope.result.current).toBe(before);
  });

  it("a tela dentro do escopo o deixa sujo e o devolve ao sair do estado sujo", () => {
    const scope = renderHook(() => useUnsentWorkScope());
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        UnsentWorkScope,
        { value: scope.result.current[0] },
        children
      );

    const screen = renderHook(({ dirty }) => useHoldSwap(dirty), {
      initialProps: { dirty: true },
      wrapper,
    });
    expect(scope.result.current[1]).toBe(true);

    screen.rerender({ dirty: false });
    expect(scope.result.current[1]).toBe(false);

    screen.rerender({ dirty: true });
    expect(scope.result.current[1]).toBe(true);

    screen.unmount();
    expect(scope.result.current[1]).toBe(false);
  });

  it("uma tela fora do escopo suja a página, mas não o escopo", () => {
    const scope = renderHook(() => useUnsentWorkScope());
    const outside = renderHook(({ dirty }) => useHoldSwap(dirty), {
      initialProps: { dirty: true },
    });
    expect(hasUnsentWork()).toBe(true);
    expect(scope.result.current[1]).toBe(false);

    outside.rerender({ dirty: false });
    expect(hasUnsentWork()).toBe(false);
    expect(scope.result.current[1]).toBe(false);

    outside.rerender({ dirty: true });
    expect(hasUnsentWork()).toBe(true);
    expect(scope.result.current[1]).toBe(false);

    outside.unmount();
    expect(hasUnsentWork()).toBe(false);
    expect(scope.result.current[1]).toBe(false);
  });
});

describe("o escopo diz o botão que envia cada forma suja", () => {
  it("junta os rótulos sem repetir, em ordem, e os tira quando a forma sai", () => {
    const scope = renderHook(() => useUnsentWorkScope());
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        UnsentWorkScope,
        { value: scope.result.current[0] },
        children
      );

    const sku = renderHook(() => useHoldSwap(true, "Salvar SKU"), { wrapper });
    renderHook(() => useHoldSwap(true, "Salvar preço"), { wrapper });
    renderHook(() => useHoldSwap(true, "Salvar preço"), { wrapper });
    renderHook(() => useHoldSwap(true), { wrapper });
    expect(scope.result.current[2]).toEqual(["Salvar preço", "Salvar SKU"]);

    sku.unmount();
    expect(scope.result.current[2]).toEqual(["Salvar preço"]);
  });

  it("a forma que continua suja e troca o rótulo (um preço virou vários) passa a dizer o novo", () => {
    const scope = renderHook(() => useUnsentWorkScope());
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        UnsentWorkScope,
        { value: scope.result.current[0] },
        children
      );
    const form = renderHook(({ label }) => useHoldSwap(true, label), {
      initialProps: { label: "Salvar preço" },
      wrapper,
    });
    expect(scope.result.current[2]).toEqual(["Salvar preço"]);

    form.rerender({ label: "Salvar preços" });
    expect(scope.result.current[2]).toEqual(["Salvar preços"]);
  });

  it("sem forma suja não há rótulo", () => {
    const scope = renderHook(() => useUnsentWorkScope());
    expect(scope.result.current[2]).toEqual([]);
  });
});
