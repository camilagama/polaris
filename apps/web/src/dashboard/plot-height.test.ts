// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePlotHeight } from "./plot-height";

const isMobile = vi.fn<() => boolean>();

vi.mock("../lib/use-mobile", () => ({
  useIsMobile: () => isMobile(),
}));

beforeEach(() => {
  isMobile.mockReset();
});

describe("usePlotHeight", () => {
  it("no celular o gráfico tem 140 px e fica parado", () => {
    isMobile.mockReturnValue(true);
    const { result } = renderHook(() => usePlotHeight());
    expect(result.current).toEqual({ height: 140, still: true });
  });

  it("no computador o gráfico tem 200 px e pode se mover", () => {
    isMobile.mockReturnValue(false);
    const { result } = renderHook(() => usePlotHeight());
    expect(result.current).toEqual({ height: 200, still: false });
  });
});
