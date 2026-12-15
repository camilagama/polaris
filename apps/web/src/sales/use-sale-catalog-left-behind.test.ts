// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type {
  InventoryBalanceEntryReadModel,
  PaymentProfileReadModel,
} from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSaleCatalog } from "./use-sale-catalog";

const profileList = vi.fn();
const listBalances = vi.fn();

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown, options: unknown) =>
        listBalances(input, options),
    },
    paymentProfile: {
      list: (input: unknown, options: unknown) => profileList(input, options),
    },
  },
}));
vi.mock("../lib/media-thumbs-flag", () => ({
  useMediaThumbsEnabled: () => false,
}));
vi.mock("../lib/current-organization-model", () => ({
  browserStorage: () => ({ name: "browser-storage" }),
}));
vi.mock("../lib/sign-out", () => ({ isSigningOut: () => false }));
vi.mock("../offline/runtime/enabled", () => ({
  OFFLINE_RUNTIME_ENABLED: false,
}));

const ORGANIZATION_ID = "org";
const onProfilesLoaded = vi.fn();
const profile = (id: string) => ({ id }) as unknown as PaymentProfileReadModel;
const entry = (variantId: string, quantity: number) =>
  ({
    listPrice: null,
    movingAverageCost: null,
    quantity,
    variantId,
    version: 1,
  }) as unknown as InventoryBalanceEntryReadModel;

const transient = () => new ORPCError("SERVICE_UNAVAILABLE");
const signalOf = (call: number, mock: typeof profileList): AbortSignal => {
  const options = mock.mock.calls[call]?.at(1) as
    | { signal: AbortSignal }
    | undefined;
  if (!options) {
    throw new Error("the call carried no options");
  }
  return options.signal;
};

/** A read that never answers by itself: it only ends when its signal aborts. */
const hangsUntilAborted = (_input: unknown, options: { signal: AbortSignal }) =>
  new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () =>
      reject(options.signal.reason)
    );
  });

const settle = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function renderCatalog(wrapper?: typeof StrictMode) {
  return renderHook(
    () => useSaleCatalog(ORGANIZATION_ID, onProfilesLoaded, null),
    { wrapper }
  );
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  profileList.mockReset();
  listBalances.mockReset();
  onProfilesLoaded.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useSaleCatalog: a leitura deixada para trás não tenta de novo", () => {
  describe("as formas de receber", () => {
    it("sair da tela depois da 1ª falha passageira não faz a 2ª chamada", async () => {
      profileList.mockRejectedValue(transient());
      const { unmount } = renderCatalog();
      await settle(0);
      expect(profileList).toHaveBeenCalledTimes(1);

      unmount();
      await settle(10_000);

      expect(profileList).toHaveBeenCalledTimes(1);
    });

    it("pedir outra leitura (Atualizar) faz a antiga parar e só a nova responde", async () => {
      profileList
        .mockRejectedValueOnce(transient())
        .mockResolvedValue({ profiles: [profile("pix")] });
      const { result } = renderCatalog();
      await settle(0);

      act(() => result.current.refresh([]));
      await settle(10_000);

      expect(profileList).toHaveBeenCalledTimes(2);
      expect(result.current.profiles).toEqual({
        status: "ready",
        value: [profile("pix")],
      });
    });

    it("a leitura em curso deixada para trás tem o signal cancelado e nenhum erro aparece", async () => {
      profileList.mockImplementationOnce(hangsUntilAborted);
      profileList.mockResolvedValue({ profiles: [profile("pix")] });
      const { result } = renderCatalog();
      await settle(0);
      const left = signalOf(0, profileList);
      expect(left.aborted).toBe(false);

      act(() => result.current.refresh([]));
      await settle(300);

      expect(left.aborted).toBe(true);
      expect(result.current.profiles.status).toBe("ready");
    });

    it("sair da tela cancela a leitura em curso", async () => {
      profileList.mockImplementation(hangsUntilAborted);
      const { unmount } = renderCatalog();
      await settle(0);
      const left = signalOf(0, profileList);

      unmount();
      await settle(300);

      expect(left.aborted).toBe(true);
    });

    it("sem sair, a 2ª tentativa responde e a tela mostra as formas de receber", async () => {
      profileList
        .mockRejectedValueOnce(transient())
        .mockResolvedValue({ profiles: [profile("pix")] });
      const { result } = renderCatalog();

      await settle(10_000);

      expect(profileList).toHaveBeenCalledTimes(2);
      expect(result.current.profiles).toEqual({
        status: "ready",
        value: [profile("pix")],
      });
      expect(onProfilesLoaded).toHaveBeenCalledWith([profile("pix")]);
    });

    it("na montagem dupla do StrictMode a leitura vale e a tela mostra as formas de receber", async () => {
      profileList.mockResolvedValue({ profiles: [profile("pix")] });
      const { result } = renderCatalog(StrictMode);

      await settle(10_000);

      expect(result.current.profiles).toEqual({
        status: "ready",
        value: [profile("pix")],
      });
    });
  });

  describe("o saldo das linhas", () => {
    beforeEach(() => {
      profileList.mockResolvedValue({ profiles: [profile("pix")] });
    });

    it("sair da tela depois da 1ª falha passageira não faz a 2ª chamada", async () => {
      listBalances.mockRejectedValue(transient());
      const { result, unmount } = renderCatalog();
      await settle(0);
      act(() => result.current.refresh(["v-1"]));
      await settle(0);
      expect(listBalances).toHaveBeenCalledTimes(1);

      unmount();
      await settle(10_000);

      expect(listBalances).toHaveBeenCalledTimes(1);
    });

    it("pedir outro refresh faz o antigo parar e só o novo preenche o saldo", async () => {
      listBalances
        .mockRejectedValueOnce(transient())
        .mockResolvedValue({ entries: [entry("v-1", 7)] });
      const { result } = renderCatalog();
      await settle(0);
      act(() => result.current.refresh(["v-1"]));
      await settle(0);

      act(() => result.current.refresh(["v-1"]));
      await settle(10_000);

      expect(listBalances).toHaveBeenCalledTimes(2);
      const balance = result.current.stock["v-1"];
      expect(balance?.status === "ready" && balance.value.quantity).toBe(7);
    });

    it("o refresh deixado para trás tem o signal cancelado e nenhum erro aparece", async () => {
      listBalances.mockImplementationOnce(hangsUntilAborted);
      listBalances.mockResolvedValue({ entries: [entry("v-1", 7)] });
      const { result } = renderCatalog();
      await settle(0);
      act(() => result.current.refresh(["v-1"]));
      await settle(0);
      const left = signalOf(0, listBalances);

      act(() => result.current.refresh(["v-1"]));
      await settle(300);

      expect(left.aborted).toBe(true);
      expect(result.current.stock["v-1"]?.status).toBe("ready");
    });

    it("sem sair, a 2ª tentativa responde e a tela mostra o saldo", async () => {
      listBalances
        .mockRejectedValueOnce(transient())
        .mockResolvedValue({ entries: [entry("v-1", 7)] });
      const { result } = renderCatalog();
      await settle(0);

      act(() => result.current.refresh(["v-1"]));
      await settle(10_000);

      expect(listBalances).toHaveBeenCalledTimes(2);
      const balance = result.current.stock["v-1"];
      expect(balance?.status === "ready" && balance.value.quantity).toBe(7);
    });
  });
});
