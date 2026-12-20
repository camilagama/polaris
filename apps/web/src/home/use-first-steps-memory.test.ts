// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearFirstSteps, rememberFirstSteps } from "../app-shell/first-steps";
import { useFirstStepsMemory } from "./use-first-steps-memory";

beforeEach(() => {
  clearFirstSteps();
});

afterEach(() => {
  cleanup();
  clearFirstSteps();
});

describe("useFirstStepsMemory", () => {
  it("diz o que a aba já sabia da loja ao abrir o Início: nada, que há passos ou que a loja vendeu", () => {
    expect(renderHook(() => useFirstStepsMemory("loja-a")).result.current).toBe(
      null
    );

    rememberFirstSteps("loja-a", { firstProductId: null });
    expect(renderHook(() => useFirstStepsMemory("loja-a")).result.current).toBe(
      "steps"
    );

    rememberFirstSteps("loja-a", null);
    expect(renderHook(() => useFirstStepsMemory("loja-a")).result.current).toBe(
      "sold"
    );
  });

  it("lê uma vez: o que a página lê depois não troca o formato do esqueleto da mesma loja", () => {
    rememberFirstSteps("loja-a", null);
    const { result, rerender } = renderHook(() =>
      useFirstStepsMemory("loja-a")
    );
    expect(result.current).toBe("sold");

    rememberFirstSteps("loja-a", { firstProductId: null });
    rerender();

    expect(result.current).toBe("sold");
  });

  it("ao trocar de loja devolve a memória da loja nova, sem herdar a da anterior", () => {
    rememberFirstSteps("loja-a", null);
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useFirstStepsMemory(id),
      { initialProps: { id: "loja-a" } }
    );
    expect(result.current).toBe("sold");

    rememberFirstSteps("loja-b", { firstProductId: null });
    rerender({ id: "loja-b" });
    expect(result.current).toBe("steps");

    rerender({ id: "loja-c" });
    expect(result.current).toBeNull();
  });
});
