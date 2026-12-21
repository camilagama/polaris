// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StockFilters } from "./stock-list-model";
import {
  type StockThresholdView,
  useLowFilterFollowsLimit,
} from "./use-stock-threshold";

type Filters = Pick<StockFilters, "stock" | "unknownCost">;

const ALL: Filters = { stock: "all", unknownCost: false };
const LOW: Filters = { stock: "low", unknownCost: false };
const WAITING: StockThresholdView = {
  lowStockThreshold: null,
  read: false,
  settled: false,
};
const ANSWERED: StockThresholdView = {
  lowStockThreshold: 3,
  read: true,
  settled: true,
};

interface Props {
  filters: Filters;
  threshold: StockThresholdView;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/inventory?filtro=saldo-baixo");
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("o filtro Baixo acompanha o limite lido do servidor", () => {
  it("o endereço pediu Baixo: aplica quando o servidor responde, uma vez só, e a loja pode voltar para Todas", () => {
    const setFilters = vi.fn();
    const { rerender } = renderHook(
      ({ filters, threshold }: Props) =>
        useLowFilterFollowsLimit({
          filters,
          openedLow: false,
          setFilters,
          threshold,
        }),
      { initialProps: { filters: ALL, threshold: WAITING } }
    );
    expect(setFilters).not.toHaveBeenCalled();

    rerender({ filters: ALL, threshold: ANSWERED });
    expect(setFilters).toHaveBeenCalledTimes(1);
    expect(setFilters).toHaveBeenLastCalledWith({ stock: "low" });

    rerender({ filters: LOW, threshold: ANSWERED });
    rerender({ filters: ALL, threshold: ANSWERED });
    expect(setFilters).toHaveBeenCalledTimes(1);
  });
});
