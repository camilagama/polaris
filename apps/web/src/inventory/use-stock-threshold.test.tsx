// @vitest-environment happy-dom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStockThreshold } from "./use-stock-threshold";

const ORGANIZATION_ID = "0199c2d0-0000-7000-8000-00000000a001";
const OTHER_ID = "0199c2d0-0000-7000-8000-00000000a002";
const KEY = (id: string) => `polaris.offline.stockSettings.${id}`;

const client = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("../lib/orpc", () => ({
  orpcClient: { stockSettings: { get: client.get } },
}));

beforeEach(() => {
  window.localStorage.clear();
  client.get.mockReset();
});
afterEach(cleanup);

describe("o limite do aviso de estoque baixo no Estoque", () => {
  it("nunca lido e sem conexão: não há limite e nada foi lido (AC-CF4-4)", () => {
    const { result } = renderHook(() =>
      useStockThreshold(ORGANIZATION_ID, false)
    );
    expect(result.current).toEqual({
      lowStockThreshold: null,
      read: false,
      settled: true,
    });
    expect(client.get).not.toHaveBeenCalled();
  });

  it("sem conexão usa a cópia que o aparelho já tem, sem chamar o servidor", () => {
    window.localStorage.setItem(
      KEY(ORGANIZATION_ID),
      '{"lowStockThreshold":3}'
    );
    const { result } = renderHook(() =>
      useStockThreshold(ORGANIZATION_ID, false)
    );
    expect(result.current).toEqual({
      lowStockThreshold: 3,
      read: true,
      settled: true,
    });
    expect(client.get).not.toHaveBeenCalled();
  });

  it("com conexão lê o servidor, passa a valer o número novo e o guarda como cópia", async () => {
    window.localStorage.setItem(
      KEY(ORGANIZATION_ID),
      '{"lowStockThreshold":3}'
    );
    client.get.mockResolvedValue({ lowStockThreshold: 5 });
    const { result } = renderHook(() =>
      useStockThreshold(ORGANIZATION_ID, true)
    );
    expect(result.current.lowStockThreshold).toBe(3);
    expect(result.current.settled).toBe(false);
    await waitFor(() => expect(result.current.lowStockThreshold).toBe(5));
    expect(result.current.settled).toBe(true);
    expect(client.get).toHaveBeenCalledWith(
      { organizationId: ORGANIZATION_ID },
      expect.anything()
    );
    expect(window.localStorage.getItem(KEY(ORGANIZATION_ID))).toBe(
      '{"lowStockThreshold":5}'
    );
  });

  it("o servidor diz desligado: o limite some, mesmo havendo cópia antiga", async () => {
    window.localStorage.setItem(
      KEY(ORGANIZATION_ID),
      '{"lowStockThreshold":3}'
    );
    client.get.mockResolvedValue({ lowStockThreshold: null });
    const { result } = renderHook(() =>
      useStockThreshold(ORGANIZATION_ID, true)
    );
    await waitFor(() => expect(result.current.lowStockThreshold).toBeNull());
    expect(result.current.read).toBe(true);
  });

  it("a leitura que falha deixa a cópia valendo e não inventa limite", async () => {
    client.get.mockRejectedValue(new Error("falhou"));
    const withCopy = renderHook(() => useStockThreshold(ORGANIZATION_ID, true));
    await waitFor(() => expect(client.get).toHaveBeenCalled());
    expect(withCopy.result.current).toEqual({
      lowStockThreshold: null,
      read: false,
      settled: false,
    });
    window.localStorage.setItem(KEY(OTHER_ID), '{"lowStockThreshold":2}');
    const other = renderHook(() => useStockThreshold(OTHER_ID, true));
    await waitFor(() => expect(client.get).toHaveBeenCalledTimes(2));
    expect(other.result.current).toEqual({
      lowStockThreshold: 2,
      read: true,
      settled: false,
    });
  });

  it("a cópia de outra loja não vale para esta", () => {
    window.localStorage.setItem(KEY(OTHER_ID), '{"lowStockThreshold":2}');
    const { result } = renderHook(() =>
      useStockThreshold(ORGANIZATION_ID, false)
    );
    expect(result.current).toEqual({
      lowStockThreshold: null,
      read: false,
      settled: true,
    });
  });

  it("a cópia corrompida é descartada e vale como não lida", () => {
    window.localStorage.setItem(
      KEY(ORGANIZATION_ID),
      '{"lowStockThreshold":0}'
    );
    const { result } = renderHook(() =>
      useStockThreshold(ORGANIZATION_ID, false)
    );
    expect(result.current).toEqual({
      lowStockThreshold: null,
      read: false,
      settled: true,
    });
  });
});
