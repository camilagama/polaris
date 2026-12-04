// @vitest-environment happy-dom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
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
afterEach(cleanup);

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
});
