// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRefusalNoticeFocus } from "./feedback-focus";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useRefusalNoticeFocus com o aviso que não chegou a ser desenhado", () => {
  it("não quebra quando o timer do foco dispara sem aviso na tela", () => {
    renderHook(() =>
      useRefusalNoticeFocus({ kind: "error", text: "Recusou." })
    );

    expect(vi.getTimerCount()).toBe(1);
    expect(() => vi.runAllTimers()).not.toThrow();
  });
});
