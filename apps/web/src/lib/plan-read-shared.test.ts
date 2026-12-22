import type { BillingPlanView } from "@polaris/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN_READ_TTL_MS, planRead as shared } from "./plan-read";

const readPlan = vi.fn();

vi.mock("./orpc", () => ({
  orpcClient: {
    billing: {
      readPlan: (input: unknown, options: unknown) => readPlan(input, options),
    },
  },
}));

const plan = {
  limits: { goals: 1, images: 50, variants: 50 },
  state: "free",
  usage: { goals: 0, images: 0, variants: 3 },
} as unknown as BillingPlanView;

describe("planRead compartilhada: o relógio e o cancelamento da leitura", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    readPlan.mockReset();
    readPlan.mockResolvedValue(plan);
    shared.clear();
  });

  afterEach(() => {
    shared.clear();
    vi.useRealTimers();
  });

  it("responde da memória dentro da TTL e lê de novo quando ela passa, pelo relógio do aparelho", async () => {
    await shared.get("org-a");
    vi.setSystemTime(1_000_000 + PLAN_READ_TTL_MS - 1000);
    await shared.get("org-a");
    expect(readPlan).toHaveBeenCalledTimes(1);

    vi.setSystemTime(1_000_000 + PLAN_READ_TTL_MS + 1000);
    await shared.get("org-a");
    expect(readPlan).toHaveBeenCalledTimes(2);
  });

  it("passa à chamada o sinal da tentativa, que é o que a corta ao sair da tela ou ao estourar", async () => {
    await shared.get("org-a");
    expect(readPlan).toHaveBeenCalledWith(
      { organizationId: "org-a" },
      { signal: expect.any(AbortSignal) }
    );
  });
});
