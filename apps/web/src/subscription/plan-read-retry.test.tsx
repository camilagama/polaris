// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planRead } from "../lib/plan-read";
import { useNearLimitRead } from "./limit-help";
import { clearPlanNotice } from "./plan-notice";

const readPlan = vi.fn();

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { role: "owner" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: {
      readPlan: (input: unknown, options: unknown) => readPlan(input, options),
    },
  },
}));

const NOW = new Date("2026-06-10T15:00:00.000Z");
const LONGEST_WAITS_MS = 1800 + 4800;

const planWith = (variants: number) => ({
  accessEndsAt: null,
  limits: { goals: 1, images: 50, variants: 50 },
  nextCharge: null,
  state: "free",
  usage: { goals: 0, images: 0, variants },
});

const unavailable = () => new ORPCError("SERVICE_UNAVAILABLE");

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  readPlan.mockReset();
  planRead.clear();
  clearPlanNotice();
});

afterEach(() => {
  cleanup();
  clearPlanNotice();
  vi.useRealTimers();
});

describe("a leitura compartilhada do plano tenta de novo antes de tirar o aviso", () => {
  it("a 1ª leitura falha de forma passageira, a 2ª responde, e o aviso aparece", async () => {
    readPlan
      .mockRejectedValueOnce(unavailable())
      .mockResolvedValue(planWith(47));

    const view = renderHook(() => useNearLimitRead("variants"));
    await advance(0);
    expect(view.result.current.settled).toBe(false);
    expect(view.result.current.view).toBeNull();

    await advance(LONGEST_WAITS_MS);

    expect(readPlan).toHaveBeenCalledTimes(2);
    expect(view.result.current.settled).toBe(true);
    expect(view.result.current.view?.usage.used).toBe(47);
  });

  it("duas telas pedindo juntas durante as tentativas fazem uma sequência só de chamadas e as duas recebem o plano", async () => {
    readPlan
      .mockRejectedValueOnce(unavailable())
      .mockResolvedValue(planWith(47));

    const view = renderHook(() => ({
      images: useNearLimitRead("images"),
      variants: useNearLimitRead("variants"),
    }));
    await advance(0);
    const late = renderHook(() => useNearLimitRead("variants"));
    await advance(LONGEST_WAITS_MS);

    expect(readPlan).toHaveBeenCalledTimes(2);
    expect(view.result.current.variants.view?.usage.used).toBe(47);
    expect(view.result.current.images.settled).toBe(true);
    expect(late.result.current.view?.usage.used).toBe(47);
  });

  it("uma tela que sai durante as tentativas não cancela a leitura da outra", async () => {
    readPlan
      .mockRejectedValueOnce(unavailable())
      .mockResolvedValue(planWith(47));

    const leaving = renderHook(() => useNearLimitRead("images"));
    const staying = renderHook(() => useNearLimitRead("variants"));
    await advance(0);
    leaving.unmount();
    await advance(LONGEST_WAITS_MS);

    expect(readPlan).toHaveBeenCalledTimes(2);
    expect(staying.result.current.view?.usage.used).toBe(47);
  });

  it("clear() durante a espera: o pedido seguinte abre leitura própria e a resposta da antiga não fica na memória", async () => {
    readPlan
      .mockRejectedValueOnce(unavailable())
      .mockResolvedValueOnce(planWith(10))
      .mockResolvedValue(planWith(48));

    const old = planRead.get("org-a");
    const oldSettled = old.then(
      (plan) => plan,
      () => null
    );
    await advance(0);
    expect(readPlan).toHaveBeenCalledTimes(1);

    planRead.clear();
    const own = planRead.get("org-a");
    await advance(0);
    expect(readPlan).toHaveBeenCalledTimes(2);
    await expect(own).resolves.toMatchObject({ usage: { variants: 10 } });

    await advance(LONGEST_WAITS_MS);
    await expect(oldSettled).resolves.toMatchObject({
      usage: { variants: 48 },
    });
    expect(readPlan).toHaveBeenCalledTimes(3);

    const kept = planRead.get("org-a");
    await expect(kept).resolves.toMatchObject({ usage: { variants: 10 } });
    expect(readPlan).toHaveBeenCalledTimes(3);
  });

  it("a leitura antiga que termina depois de um clear() não tira do ar a leitura própria que ainda corre", async () => {
    let answerOwn: (plan: unknown) => void = () => undefined;
    readPlan
      .mockRejectedValueOnce(unavailable())
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerOwn = resolve;
          })
      )
      .mockResolvedValue(planWith(48));

    const old = planRead.get("org-a");
    await advance(0);
    planRead.clear();
    const own = planRead.get("org-a");
    await advance(LONGEST_WAITS_MS);
    await expect(old).resolves.toMatchObject({ usage: { variants: 48 } });
    expect(readPlan).toHaveBeenCalledTimes(3);

    const joined = planRead.get("org-a");
    expect(readPlan).toHaveBeenCalledTimes(3);
    answerOwn(planWith(10));
    await expect(own).resolves.toMatchObject({ usage: { variants: 10 } });
    await expect(joined).resolves.toMatchObject({ usage: { variants: 10 } });
  });

  it("três falhas passageiras: sem aviso e com o espaço solto, depois de exatamente três chamadas", async () => {
    readPlan.mockRejectedValue(unavailable());

    const view = renderHook(() => useNearLimitRead("variants"));
    await advance(0);
    expect(view.result.current.settled).toBe(false);
    await advance(LONGEST_WAITS_MS);

    expect(readPlan).toHaveBeenCalledTimes(3);
    expect(view.result.current.settled).toBe(true);
    expect(view.result.current.view).toBeNull();
  });

  it("uma recusa definitiva faz uma chamada só", async () => {
    readPlan.mockRejectedValue(new ORPCError("FORBIDDEN"));

    const view = renderHook(() => useNearLimitRead("variants"));
    await advance(LONGEST_WAITS_MS);

    expect(readPlan).toHaveBeenCalledTimes(1);
    expect(view.result.current.settled).toBe(true);
    expect(view.result.current.view).toBeNull();
  });
});
