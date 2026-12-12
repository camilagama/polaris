import { describe, expect, it } from "vitest";
import {
  type PlanNoticeRead,
  planNoticeIsOld,
  rememberedPlanNotice,
  rememberPlanNotice,
} from "../subscription/plan-notice";

const freePlan = (variantsUsed: number, variantsLimit: number | null) =>
  ({
    accessEndsAt: null,
    limits: { goals: 1, images: 50, variants: variantsLimit },
    nextCharge: null,
    state: "free",
    usage: { goals: 0, images: 0, variants: variantsUsed },
  }) as unknown as PlanNoticeRead;

describe("o aviso do plano guardado na aba", () => {
  it("guarda e devolve uma loja sem nenhuma variante usada (0 de 50)", () => {
    rememberPlanNotice("org-1", freePlan(0, 50), 1_000_000, null);

    expect(rememberedPlanNotice("org-1", null)?.variants).toEqual({
      max: 50,
      used: 0,
    });
  });

  it("guarda 1 de 50; sem limite de variantes, ou com a contagem -1 que rememberPlanNotice guarda, a leitura não devolve contagem", () => {
    rememberPlanNotice("org-1", freePlan(1, 50), 1_000_000, null);
    expect(rememberedPlanNotice("org-1", null)?.variants).toEqual({
      max: 50,
      used: 1,
    });

    rememberPlanNotice("org-1", freePlan(3, null), 1_000_000, null);
    expect(rememberedPlanNotice("org-1", null)?.variants).toBeNull();

    rememberPlanNotice("org-1", freePlan(-1, 50), 1_000_000, null);
    expect(rememberedPlanNotice("org-1", null)?.variants).toBeNull();
  });
});

describe("quando o aviso do plano pede nova leitura", () => {
  const readAt = 1_000_000;

  it("a leitura do mesmo instante ainda vale", () => {
    expect(planNoticeIsOld({ readAt }, readAt)).toBe(false);
  });
});
