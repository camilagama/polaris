import { afterEach, describe, expect, it } from "vitest";
import {
  clearPlanNotice,
  legacyCheckoutReturnPath,
  PLAN_NOTICE_KEY,
  planNoticeIsOld,
  rememberedPlanNotice,
  trialChargeDay,
} from "./plan-notice";

function fakeStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    values,
  };
}

describe("legacyCheckoutReturnPath: os três retornos do checkout antigo", () => {
  it("leva cada retorno à Assinatura, com o mesmo valor", () => {
    for (const value of ["concluida", "cancelada", "expirada"]) {
      const path = legacyCheckoutReturnPath("/", `?assinatura=${value}`);
      expect(path).not.toBeNull();
      expect(path?.endsWith(`&retorno=${value}`)).toBe(true);
    }
  });
});

describe("planNoticeIsOld: a janela é de 5 minutos", () => {
  it("não é velho um milissegundo antes dos 5 minutos e é velho nos 5 minutos", () => {
    const fiveMinutes = 5 * 60_000;
    expect(planNoticeIsOld({ readAt: 1000 }, 1000 + fiveMinutes - 1)).toBe(
      false
    );
    expect(planNoticeIsOld({ readAt: 1000 }, 1000 + fiveMinutes)).toBe(true);
  });
});

describe("trialChargeDay: só um dia inteiro AAAA-MM-DD vira dd/mm", () => {
  it("sem o dia ou sem o mês, não diz data", () => {
    expect(
      trialChargeDay(
        { nextChargeOn: "2026-11", state: "trialing" },
        "2026-10-01"
      )
    ).toBeNull();
    expect(
      trialChargeDay({ nextChargeOn: "2027", state: "trialing" }, "2026-01-01")
    ).toBeNull();
    expect(
      trialChargeDay(
        { nextChargeOn: "2026--10", state: "trialing" },
        "2025-01-01"
      )
    ).toBeNull();
  });
});

describe("rememberedPlanNotice: o dia da próxima cobrança guardado", () => {
  afterEach(() => {
    clearPlanNotice(null);
  });

  it("recusa um dia com algo depois do AAAA-MM-DD", () => {
    const store = fakeStore();
    for (const nextChargeOn of ["2026-11-10T03:00:00Z", "2026-11-10 x"]) {
      store.values.set(
        PLAN_NOTICE_KEY,
        JSON.stringify({
          accessEndsAt: null,
          nextChargeOn,
          organizationId: "loja-a",
          readAt: 1,
          state: "trialing",
        })
      );
      expect(rememberedPlanNotice("loja-a", store)).toBeNull();
    }
  });
});
