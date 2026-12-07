// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({
  plan: vi.fn(),
  profiles: vi.fn(),
  setup: vi.fn(),
}));
vi.mock("../lib/plan-read", () => ({ planRead: { get: reads.plan } }));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: { list: reads.profiles },
    publicCatalog: { setup: reads.setup },
  },
}));

const { useSettingsRowStates } = await import("./settings-screen");

const FREE_PLAN = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 50, variants: 50 },
  method: null,
  nextCharge: null,
  offer: { methods: ["card"], prices: [{ amount: "24.90", cycleMonths: 1 }] },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: true,
  usage: { goals: 0, images: 0, variants: 0 },
};

const ALL = ["assinatura", "catalogo-publico", "formas-de-receber"];

beforeEach(() => {
  reads.plan.mockReset();
  reads.profiles.mockReset();
  reads.setup.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("o estado de cada linha da lista de Configurações", () => {
  it("diz o plano, se o catálogo está ligado e quantos perfis há", async () => {
    reads.plan.mockResolvedValue(FREE_PLAN);
    reads.setup.mockResolvedValue({
      enabled: true,
      profile: { published: true },
    });
    reads.profiles.mockResolvedValue({ profiles: [{}, {}] });
    const { result } = renderHook(() => useSettingsRowStates("org", ALL));
    await waitFor(() =>
      expect(result.current).toEqual({
        assinatura: "Plano Free",
        "catalogo-publico": "Ligado",
        "formas-de-receber": "2 formas",
      })
    );
  });

  it("a linha Assinatura pede a leitura de agora, não a guardada até 10 s", async () => {
    reads.plan.mockResolvedValue(FREE_PLAN);
    const { result } = renderHook(() =>
      useSettingsRowStates("org", ["assinatura"])
    );
    await waitFor(() =>
      expect(result.current).toEqual({ assinatura: "Plano Free" })
    );
    expect(reads.plan).toHaveBeenCalledWith("org", { fresh: true });
  });

  it("catálogo sem publicação, ou fora do plano, é Desligado; um perfil é no singular", async () => {
    reads.setup.mockResolvedValue({
      enabled: false,
      profile: { published: true },
    });
    reads.profiles.mockResolvedValue({ profiles: [{}] });
    const { result } = renderHook(() =>
      useSettingsRowStates("org", ["catalogo-publico", "formas-de-receber"])
    );
    await waitFor(() =>
      expect(result.current).toEqual({
        "catalogo-publico": "Desligado",
        "formas-de-receber": "1 forma",
      })
    );
  });

  it("uma leitura que falha deixa só aquela linha sem estado", async () => {
    reads.plan.mockRejectedValue(new TypeError("Failed to fetch"));
    reads.setup.mockResolvedValue({ enabled: true, profile: null });
    reads.profiles.mockResolvedValue({ profiles: [] });
    const { result } = renderHook(() => useSettingsRowStates("org", ALL));
    await waitFor(() =>
      expect(result.current).toEqual({
        "catalogo-publico": "Desligado",
        "formas-de-receber": "Nenhuma forma de receber",
      })
    );
  });

  it("só lê as abas que a pessoa tem", async () => {
    reads.profiles.mockResolvedValue({ profiles: [] });
    renderHook(() => useSettingsRowStates("org", ["formas-de-receber"]));
    await waitFor(() => expect(reads.profiles).toHaveBeenCalled());
    expect(reads.plan).not.toHaveBeenCalled();
    expect(reads.setup).not.toHaveBeenCalled();
  });

  it("a 1ª leitura do catálogo e das formas que falha por instabilidade é repetida e a linha diz o estado", async () => {
    vi.useFakeTimers();
    reads.setup
      .mockRejectedValueOnce(new ORPCError("SERVICE_UNAVAILABLE"))
      .mockResolvedValue({ enabled: true, profile: { published: true } });
    reads.profiles
      .mockRejectedValueOnce(new ORPCError("SERVICE_UNAVAILABLE"))
      .mockResolvedValue({ profiles: [{}] });
    const { result } = renderHook(() =>
      useSettingsRowStates("org", ["catalogo-publico", "formas-de-receber"])
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current).toEqual({});
    expect(reads.setup).toHaveBeenCalledTimes(1);
    expect(reads.profiles).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(result.current).toEqual({
      "catalogo-publico": "Ligado",
      "formas-de-receber": "1 forma",
    });
    expect(reads.setup).toHaveBeenCalledTimes(2);
    expect(reads.profiles).toHaveBeenCalledTimes(2);
  });

  it("uma recusa não espera repetição: a linha fica só com o nome", async () => {
    vi.useFakeTimers();
    reads.setup.mockRejectedValue(new ORPCError("FORBIDDEN"));
    reads.profiles.mockRejectedValue(new ORPCError("FORBIDDEN"));
    const { result } = renderHook(() =>
      useSettingsRowStates("org", ["catalogo-publico", "formas-de-receber"])
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(result.current).toEqual({});
    expect(reads.setup).toHaveBeenCalledTimes(1);
    expect(reads.profiles).toHaveBeenCalledTimes(1);
  });

  it("sair da lista cancela a repetição em espera", async () => {
    vi.useFakeTimers();
    reads.setup.mockRejectedValue(new ORPCError("SERVICE_UNAVAILABLE"));
    const { unmount } = renderHook(() =>
      useSettingsRowStates("org", ["catalogo-publico"])
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(reads.setup).toHaveBeenCalledTimes(1);
  });

  it("sair da lista aborta o signal da leitura em voo", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    reads.setup.mockImplementation(
      (_input: unknown, options: { signal: AbortSignal }) => {
        signals.push(options.signal);
        return new Promise(() => undefined);
      }
    );
    const { unmount } = renderHook(() =>
      useSettingsRowStates("org", ["catalogo-publico"])
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(signals[0]?.aborted).toBe(true);
  });

  it("depois das 3 leituras que falham por instabilidade, a linha fica só com o nome", async () => {
    vi.useFakeTimers();
    reads.setup.mockRejectedValue(new ORPCError("SERVICE_UNAVAILABLE"));
    reads.profiles.mockResolvedValue({ profiles: [] });
    const { result } = renderHook(() =>
      useSettingsRowStates("org", ["catalogo-publico", "formas-de-receber"])
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(reads.setup).toHaveBeenCalledTimes(3);
    expect(result.current).toEqual({
      "formas-de-receber": "Nenhuma forma de receber",
    });
  });
});
