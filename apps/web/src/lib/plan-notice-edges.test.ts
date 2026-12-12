import { describe, expect, it } from "vitest";
import {
  PLAN_NOTICE_FOR_MS,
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

  it("guarda 1 de 50 e não guarda contagem quando o plano não tem limite de variantes", () => {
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

  it("vale até um milissegundo antes dos 5 minutos e vence nos 5 minutos", () => {
    expect(planNoticeIsOld({ readAt }, readAt + PLAN_NOTICE_FOR_MS - 1)).toBe(
      false
    );
    expect(planNoticeIsOld({ readAt }, readAt + PLAN_NOTICE_FOR_MS)).toBe(true);
  });

  it('uma leitura "do futuro" (o relógio voltou) e a ausência de leitura pedem nova leitura', () => {
    expect(planNoticeIsOld({ readAt }, readAt - 1)).toBe(true);
    expect(planNoticeIsOld(null, readAt)).toBe(true);
  });
});
