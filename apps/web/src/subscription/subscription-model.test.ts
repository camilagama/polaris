import type { BillingPlanView } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { notifyPlanUsageChanged } from "../lib/plan-usage-changes";
import {
  accessDateText,
  clearPlanNotice,
  daysUntil,
  graceNotice,
  legacyCheckoutReturnPath,
  noPlanReadBackoff,
  noPlanReadsInFlight,
  PLAN_NOTICE_FOR_MS,
  PLAN_NOTICE_KEY,
  planNoticeIsOld,
  planNoticeRetryDelayMs,
  planReadBackoffFor,
  planReadEnded,
  planReadFailed,
  planReadInFlight,
  planReadStarted,
  planReadSucceeded,
  rememberedPlanNotice,
  rememberPlanNotice,
  trialChargeDay,
  untilText,
} from "./plan-notice";
import {
  abandonedCheckoutText,
  checkoutRefusal,
  checkoutReturnOf,
  defaultCycle,
  firstChargeDay,
  keptLine,
  offerCycles,
  offerTerms,
  paymentLines,
  planHeadline,
  readRefusal,
  REFUND_RULE,
  refundPendingNotice,
  refundRuleLine,
  safeProviderUrl,
  usageRows,
  waitsForProvider,
} from "./subscription-model";

function plan(overrides: Partial<BillingPlanView> = {}): BillingPlanView {
  return {
    accessEndsAt: null,
    cycleMonths: null,
    kept: { historyMonths: 3, products: 18, sales: 47 },
    limits: { goals: 1, images: 30, variants: 50 },
    method: null,
    nextCharge: null,
    offer: {
      methods: ["card", "pix_automatic"],
      prices: [
        { amount: "24.90", cycleMonths: 1 },
        { amount: "249.00", cycleMonths: 12 },
      ],
    },
    recovery: null,
    refund: null,
    refundPending: false,
    refundWindowEndedOn: null,
    renewalCancelled: false,
    resubscribeFrom: null,
    state: "free",
    trialAvailable: true,
    usage: { goals: 1, images: 12, variants: 38 },
    ...overrides,
  } as BillingPlanView;
}

const NOW = new Date("2026-10-23T15:00:00Z");

function rpcError(
  code: string,
  reason: string,
  extra: { message?: string; until?: string } = {}
) {
  const { message = "", until } = extra;
  return {
    code,
    data: until === undefined ? { reason } : { reason, until },
    message,
  };
}

describe("planHeadline", () => {
  it("says Free with the variants in use", () => {
    expect(planHeadline(plan(), NOW)).toEqual({
      badge: null,
      support: "Você usa 38 de 50 variantes.",
      title: "Plano Free",
    });
  });

  it("writes the variants of a store with thousands with the dot", () => {
    const view = plan({
      limits: { goals: 1, images: 30, variants: 2000 },
      usage: { goals: 0, images: 0, variants: 1234 },
    });
    expect(planHeadline(view, NOW).support).toBe(
      "Você usa 1.234 de 2.000 variantes."
    );
  });

  it("has no support line when variants are unlimited", () => {
    const view = plan({ limits: { goals: 1, images: 30, variants: null } });
    expect(planHeadline(view, NOW).support).toBeNull();
  });

  it("flags Free over the limit", () => {
    const headline = planHeadline(plan({ state: "free_over_limit" }), NOW);
    expect(headline.title).toBe("Plano Free");
    expect(headline.badge?.text).toBe("acima do limite");
  });

  it("asks to authorize the payment on trial_setup", () => {
    expect(planHeadline(plan({ state: "trial_setup" }), NOW).title).toBe(
      "Falta autorizar o pagamento"
    );
  });

  it("says 7 dias grátis and the first charge for a card trial", () => {
    const headline = planHeadline(
      plan({
        method: "card",
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-10-30" },
        state: "trialing",
      }),
      NOW
    );
    expect(headline.badge?.text).toBe("7 dias grátis");
    expect(headline.support).toBe(
      "A primeira cobrança é em 30/10/2026. Cancele antes e nada é cobrado."
    );
  });

  it("never says 7 dias in a Pix trial", () => {
    const headline = planHeadline(
      plan({
        method: "pix_automatic",
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-10-30" },
        state: "trialing",
      }),
      NOW
    );
    expect(headline.badge?.text).toBe("teste grátis");
    const all = `${headline.title} ${headline.badge?.text} ${headline.support}`;
    expect(all).not.toContain("7 dias");
  });

  it("says Plano Pro and Ativo, with no support line, when active and the Pagamento block says the next charge", () => {
    const headline = planHeadline(
      plan({
        method: "card",
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
        state: "active",
      }),
      NOW
    );
    expect(headline.title).toBe("Plano Pro");
    expect(headline.badge?.text).toBe("Ativo");
    expect(headline.support).toBeNull();
  });

  it("keeps the next charge under the badge when active and there is no Pagamento block (method not ready)", () => {
    const headline = planHeadline(
      plan({
        method: null,
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
        state: "active",
      }),
      NOW
    );
    expect(headline.support).toBe("Próxima cobrança em 23/11/2026, R$ 24,90.");
  });

  it("keeps the first charge and its promise under the badge while trialing, with the block on the screen", () => {
    const view = plan({
      cycleMonths: 1,
      method: "card",
      nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-10-30" },
      state: "trialing",
    });
    expect(paymentLines(view)).not.toBeNull();
    expect(planHeadline(view, NOW).support).toBe(
      "A primeira cobrança é em 30/10/2026. Cancele antes e nada é cobrado."
    );
  });

  it("names the last day of access when the renewal is cancelled", () => {
    const headline = planHeadline(
      plan({
        accessEndsAt: "2026-11-24T03:00:00.000Z",
        renewalCancelled: true,
        state: "active",
      }),
      NOW
    );
    expect(headline.title).toBe("Pro até 23/11/2026");
    expect(headline.badge?.text).toBe("Renovação cancelada");
  });

  it("flags a pending refund after cancelling", () => {
    const headline = planHeadline(
      plan({
        accessEndsAt: "2026-11-24T03:00:00.000Z",
        refundPending: true,
        renewalCancelled: true,
        state: "active",
      }),
      NOW
    );
    expect(headline.badge?.text).toBe("Reembolso pendente");
    expect(headline.title).toBe("Pro até 23/11/2026");
  });

  it("counts the days left in grace", () => {
    const headline = planHeadline(
      plan({ accessEndsAt: "2026-10-31T03:00:00.000Z", state: "grace" }),
      NOW
    );
    expect(headline.title).toBe("Pagamento não confirmado");
    expect(headline.badge?.text).toBe("7 dias");
    expect(headline.support).toBe(
      "Seu Pro vai até 30/10/2026. Depois a loja volta ao Free e seus dados ficam."
    );
  });

  it("says último dia on the last day of grace", () => {
    const headline = planHeadline(
      plan({ accessEndsAt: "2026-10-31T03:00:00.000Z", state: "grace" }),
      new Date("2026-10-30T20:00:00Z")
    );
    expect(headline.badge?.text).toBe("último dia");
  });

  it("never counts negative days after the grace ended", () => {
    const headline = planHeadline(
      plan({ accessEndsAt: "2026-10-31T03:00:00.000Z", state: "grace" }),
      new Date("2026-11-05T15:00:00Z")
    );
    expect(headline.badge?.text).toBe("último dia");
  });
});

describe("graceNotice", () => {
  const grace = (accessEndsAt: string | null) =>
    plan({ accessEndsAt, state: "grace" });

  it("is null outside grace", () => {
    expect(graceNotice(plan({ state: "active" }), NOW)).toBeNull();
    expect(graceNotice(plan(), NOW)).toBeNull();
  });

  it("is null in grace without an end date", () => {
    expect(graceNotice(grace(null), NOW)).toBeNull();
  });

  it("says 7 dias on the first day", () => {
    expect(graceNotice(grace("2026-10-31T03:00:00.000Z"), NOW)).toEqual({
      description:
        "Seu Pro vai até 30/10/2026 (7 dias); depois a loja volta ao Free e seus dados ficam.",
      title: "O último pagamento não foi confirmado.",
    });
  });

  it("says 1 dia the day before the last", () => {
    const notice = graceNotice(
      grace("2026-10-31T03:00:00.000Z"),
      new Date("2026-10-29T15:00:00Z")
    );
    expect(notice?.description).toContain("(1 dia)");
  });

  it("says último dia until the end of the day in Sao Paulo", () => {
    const notice = graceNotice(
      grace("2026-10-31T03:00:00.000Z"),
      new Date("2026-10-31T02:59:00Z")
    );
    expect(notice?.description).toContain("(último dia)");
  });

  it("still counts the previous day at 23:59:59 in Sao Paulo", () => {
    const notice = graceNotice(
      grace("2026-10-31T03:00:00.000Z"),
      new Date("2026-10-30T02:59:59Z")
    );
    expect(notice?.description).toContain("(1 dia)");
  });
});

describe("keptLine", () => {
  it("lists sales, products and months of history", () => {
    expect(keptLine({ historyMonths: 3, products: 18, sales: 47 })).toBe(
      "O que a sua loja já guardou: 47 vendas, 18 produtos e 3 meses de histórico. Seus dados não são apagados."
    );
  });

  it("uses the singular for 1", () => {
    expect(keptLine({ historyMonths: 1, products: 1, sales: 1 })).toBe(
      "O que a sua loja já guardou: 1 venda, 1 produto e 1 mês de histórico. Seus dados não são apagados."
    );
  });

  it("leaves out a part at 0", () => {
    expect(keptLine({ historyMonths: 3, products: 18, sales: 0 })).toBe(
      "O que a sua loja já guardou: 18 produtos e 3 meses de histórico. Seus dados não são apagados."
    );
  });

  it("has no connector with a single part", () => {
    const line = keptLine({ historyMonths: 0, products: 0, sales: 5 });
    expect(line).toBe(
      "O que a sua loja já guardou: 5 vendas. Seus dados não são apagados."
    );
    expect(line).not.toContain(" e ");
  });

  it("is null when all three are 0", () => {
    expect(keptLine({ historyMonths: 0, products: 0, sales: 0 })).toBeNull();
  });
});

describe("refundPendingNotice", () => {
  it("is null without a pending refund", () => {
    expect(refundPendingNotice(plan())).toBeNull();
  });

  it("says until when the app can still complete the refund", () => {
    const notice = refundPendingNotice(
      plan({
        refund: {
          amount: "24.90",
          until: "2026-10-31T02:59:59.000Z",
          via: "app",
        },
        refundPending: true,
      } as Partial<BillingPlanView>)
    );
    expect(notice?.title).toBe("Reembolso não concluído.");
    expect(notice?.description).toContain("até 30/10/2026, 23:59");
  });

  it("hands the refund to support past 72 hours", () => {
    const notice = refundPendingNotice(
      plan({ refund: null, refundPending: true })
    );
    expect(notice).toEqual({
      description:
        "Cancelamos a renovação. Nada será cobrado a mais. Você recebe um e-mail quando o reembolso for concluído.",
      title: "Reembolso em andamento.",
    });
    expect(`${notice?.title} ${notice?.description}`).not.toContain("Tentar");
  });
});

describe("refundRuleLine (AS-14, Emenda 2)", () => {
  const ENDED =
    "O reembolso integral vale nos primeiros 7 dias depois da primeira cobrança. Esse prazo terminou em 17/10/2026.";
  const refund = {
    amount: "24.90",
    until: "2026-10-18T02:59:59.000Z",
    via: "app" as const,
  };
  const pro = {
    accessEndsAt: "2026-11-11T03:00:00.000Z",
    method: "card" as const,
    state: "active" as const,
  };

  it.each([
    // the state × the window × refundPending → the line
    ["Free (the offer)", plan(), REFUND_RULE],
    [
      "Free, still with the date of an old window",
      plan({ refundWindowEndedOn: "2026-10-17" }),
      REFUND_RULE,
    ],
    ["Free over the limit", plan({ state: "free_over_limit" }), REFUND_RULE],
    ["waiting for the method", plan({ state: "trial_setup" }), REFUND_RULE],
    ["trial", plan({ state: "trialing" }), REFUND_RULE],
    [
      "trial, renewal cancelled",
      plan({ state: "trialing", renewalCancelled: true }),
      null,
    ],
    ["Pro in the window, card", plan({ ...pro, refund }), REFUND_RULE],
    [
      "Pro in the window, Pix by support",
      plan({ ...pro, refund: { ...refund, via: "suporte" } }),
      REFUND_RULE,
    ],
    [
      "Pro in the window, renewal cancelled",
      plan({ ...pro, refund, renewalCancelled: true }),
      REFUND_RULE,
    ],
    [
      "Pro after the 7th day",
      plan({ ...pro, refundWindowEndedOn: "2026-10-17" }),
      ENDED,
    ],
    [
      "Pro after the renewal",
      plan({
        ...pro,
        accessEndsAt: "2026-12-11T03:00:00.000Z",
        refundWindowEndedOn: "2026-10-17",
      }),
      ENDED,
    ],
    [
      "renewal cancelled, window over",
      plan({
        ...pro,
        refundWindowEndedOn: "2026-10-17",
        renewalCancelled: true,
      }),
      ENDED,
    ],
    ["Pro without any date from the server", plan({ ...pro }), null],
    [
      "Pro read from a Worker of the previous version (no field)",
      { ...plan({ ...pro }), refundWindowEndedOn: undefined } as never,
      null,
    ],
    [
      "refund not completed, in the 72 hours",
      plan({ ...pro, refund, refundPending: true, renewalCancelled: true }),
      null,
    ],
    [
      "refund not completed, with support",
      plan({
        ...pro,
        refundPending: true,
        refundWindowEndedOn: "2026-10-17",
        renewalCancelled: true,
      }),
      null,
    ],
    ["refund not completed, back on Free", plan({ refundPending: true }), null],
    [
      "grace",
      plan({ ...pro, refundWindowEndedOn: "2026-10-17", state: "grace" }),
      null,
    ],
  ])("%s", (_label, value, line) => {
    expect(refundRuleLine(value)).toBe(line);
  });

  it("never says the rule where the screen speaks of the refund asked or of the charge that failed", () => {
    for (const value of [
      plan({ ...pro, refund, refundPending: true }),
      plan({ ...pro, refundPending: true }),
      plan({ ...pro, refund, state: "grace" }),
    ]) {
      expect(refundRuleLine(value) ?? "").not.toContain("Você pode desistir");
      expect(refundRuleLine(value) ?? "").not.toContain("reembolso integral");
    }
  });
});

describe("offerCycles and defaultCycle", () => {
  it("lists monthly first, with the annual bonus and per-month price", () => {
    const [monthly, annual] = offerCycles(plan());
    expect(monthly).toMatchObject({
      bonus: null,
      cycleMonths: 1,
      price: "R$ 24,90",
      unit: "por mês",
    });
    expect(annual).toMatchObject({
      bonus: "2 meses grátis",
      cycleMonths: 12,
      price: "R$ 249,00",
      unit: "por ano · R$ 20,75 por mês",
    });
  });

  it("sorts the prices whatever the input order", () => {
    const cycles = offerCycles(
      plan({
        offer: {
          methods: ["card"],
          prices: [
            { amount: "249.00", cycleMonths: 12 },
            { amount: "24.90", cycleMonths: 1 },
          ],
        },
      })
    );
    expect(cycles.map((cycle) => cycle.cycleMonths)).toEqual([1, 12]);
  });

  it("has no bonus when the saving is under one month", () => {
    const cycles = offerCycles(
      plan({
        offer: {
          methods: ["card"],
          prices: [
            { amount: "24.90", cycleMonths: 1 },
            { amount: "290.00", cycleMonths: 12 },
          ],
        },
      })
    );
    expect(cycles[1]?.bonus).toBeNull();
  });

  it("follows the catalog amount in the text", () => {
    const cycles = offerCycles(
      plan({
        offer: {
          methods: ["card"],
          prices: [{ amount: "29.90", cycleMonths: 1 }],
        },
      })
    );
    expect(cycles[0]?.price).toBe("R$ 29,90");
  });

  it("chooses monthly by default", () => {
    expect(defaultCycle(offerCycles(plan()))).toBe(1);
  });

  it("falls back to the first cycle without a monthly price", () => {
    const cycles = offerCycles(
      plan({
        offer: {
          methods: ["card"],
          prices: [{ amount: "249.00", cycleMonths: 12 }],
        },
      })
    );
    expect(defaultCycle(cycles)).toBe(12);
  });

  it("has no default without prices", () => {
    expect(defaultCycle([])).toBeNull();
  });
});

describe("offerTerms and firstChargeDay", () => {
  it("offers 7 dias grátis on the card", () => {
    expect(
      offerTerms({
        amount: "24.90",
        method: "card",
        now: NOW,
        trialAvailable: true,
      })
    ).toEqual({
      action: "Começar os 7 dias grátis",
      charge:
        "A primeira cobrança, de R$ 24,90, é em 30/10/2026. Cancele antes e nada é cobrado.",
      lead: "7 dias grátis.",
    });
  });

  it("offers a trial without a number of days on Pix", () => {
    const terms = offerTerms({
      amount: "24.90",
      method: "pix_automatic",
      now: NOW,
      trialAvailable: true,
    });
    expect(terms.action).toBe("Começar o teste grátis");
    expect(`${terms.action} ${terms.lead} ${terms.charge}`).not.toContain(
      "7 dias"
    );
  });

  it("charges today when the trial was used", () => {
    expect(
      offerTerms({
        amount: "24.90",
        method: "card",
        now: NOW,
        trialAvailable: false,
      })
    ).toEqual({
      action: "Assinar o Pro",
      charge: "A primeira cobrança, de R$ 24,90, é hoje.",
      lead: "Seu teste grátis já foi usado.",
    });
  });

  it("never says sem cartão", () => {
    for (const method of ["card", "pix_automatic"] as const) {
      for (const trialAvailable of [true, false]) {
        const terms = offerTerms({
          amount: "24.90",
          method,
          now: NOW,
          trialAvailable,
        });
        expect(JSON.stringify(terms).toLowerCase()).not.toContain("sem cartão");
      }
    }
  });

  it("uses the Sao Paulo day for the first charge", () => {
    expect(firstChargeDay(new Date("2026-10-24T02:30:00Z"), true)).toBe(
      "2026-10-30"
    );
  });

  it("is today in Sao Paulo without a trial", () => {
    expect(firstChargeDay(new Date("2026-10-24T02:30:00Z"), false)).toBe(
      "2026-10-23"
    );
  });
});

describe("paymentLines", () => {
  it("is null on free and trial_setup", () => {
    expect(paymentLines(plan())).toBeNull();
    expect(
      paymentLines(plan({ method: "card", state: "trial_setup" }))
    ).toBeNull();
  });

  it("lists method, cycle alone and next charge when active: the day and the amount once", () => {
    expect(
      paymentLines(
        plan({
          cycleMonths: 1,
          method: "card",
          nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
          state: "active",
        })
      )
    ).toEqual([
      { label: "Como paga", value: "Cartão de crédito" },
      { label: "Cobrança", value: "Mensal" },
      { label: "Próxima cobrança", value: "23/11/2026 · R$ 24,90" },
    ]);
  });

  it("the annual cycle: Ciclo is Anual and the day and the amount stay in Próxima cobrança", () => {
    const lines = paymentLines(
      plan({
        cycleMonths: 12,
        method: "card",
        nextCharge: { amount: "249.00", cycleMonths: 12, on: "2026-12-12" },
        state: "active",
      })
    );
    expect(lines).toEqual([
      { label: "Como paga", value: "Cartão de crédito" },
      { label: "Cobrança", value: "Anual" },
      { label: "Próxima cobrança", value: "12/12/2026 · R$ 249,00" },
    ]);
  });

  it("without an amount the day stays only in Próxima cobrança", () => {
    const lines = paymentLines(
      plan({
        cycleMonths: 1,
        method: "card",
        nextCharge: { amount: null, cycleMonths: 1, on: "2026-11-23" },
        state: "active",
      })
    );
    expect(lines).toEqual([
      { label: "Como paga", value: "Cartão de crédito" },
      { label: "Cobrança", value: "Mensal" },
      { label: "Próxima cobrança", value: "23/11/2026" },
    ]);
  });

  describe("the cycle of the next charge (a renewal at another amount, or a change of cycle waiting)", () => {
    const paid = (nextCharge: BillingPlanView["nextCharge"]) =>
      plan({ cycleMonths: 1, method: "card", nextCharge, state: "active" });

    it("renewed at another amount in the same cycle: the amount in force with the day, once", () => {
      const view = paid({ amount: "29.90", cycleMonths: 1, on: "2026-11-23" });
      expect(paymentLines(view)).toEqual([
        { label: "Como paga", value: "Cartão de crédito" },
        { label: "Cobrança", value: "Mensal" },
        { label: "Próxima cobrança", value: "23/11/2026 · R$ 29,90" },
      ]);
      expect(planHeadline(view, NOW).support).toBeNull();
    });

    it("of another cycle with its amount: the cycle line has no amount, the next charge names its cycle", () => {
      const view = paid({
        amount: "249.00",
        cycleMonths: 12,
        on: "2026-12-12",
      });
      expect(paymentLines(view)).toEqual([
        { label: "Como paga", value: "Cartão de crédito" },
        { label: "Cobrança", value: "Mensal" },
        { label: "Próxima cobrança", value: "12/12/2026 · R$ 249,00 · Anual" },
      ]);
    });

    it("of another cycle without an amount: the day is kept, the value comes at the renewal, and no old amount is shown", () => {
      const view = paid({ amount: null, cycleMonths: 12, on: "2026-12-12" });
      expect(paymentLines(view)).toEqual([
        { label: "Como paga", value: "Cartão de crédito" },
        { label: "Cobrança", value: "Mensal" },
        {
          label: "Próxima cobrança",
          value: "12/12/2026 · Anual · valor na renovação",
        },
      ]);
      expect(planHeadline(view, NOW).support).toBeNull();
      expect(JSON.stringify(paymentLines(view))).not.toContain("R$");
    });

    it("of another cycle without an amount and no Pagamento block: the line under the badge keeps the day and the new cycle", () => {
      const view = plan({
        cycleMonths: 1,
        method: null,
        nextCharge: { amount: null, cycleMonths: 12, on: "2026-12-12" },
        state: "active",
      });
      expect(paymentLines(view)).toBeNull();
      expect(planHeadline(view, NOW).support).toBe(
        "Próxima cobrança em 12/12/2026, já no ciclo Anual; o valor aparece na renovação."
      );
    });

    it("a Worker that sends no cycle in the next charge reads as the current cycle, as before", () => {
      const view = paid({
        amount: "24.90",
        on: "2026-11-23",
      } as BillingPlanView["nextCharge"]);
      expect(paymentLines(view)?.[1]).toEqual({
        label: "Cobrança",
        value: "Mensal",
      });
      expect(paymentLines(view)?.[2]).toEqual({
        label: "Próxima cobrança",
        value: "23/11/2026 · R$ 24,90",
      });
    });
  });

  it("calls it Primeira cobrança while trialing", () => {
    const lines = paymentLines(
      plan({
        cycleMonths: 1,
        method: "card",
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-10-30" },
        state: "trialing",
      })
    );
    expect(lines?.[2]).toEqual({
      label: "Primeira cobrança",
      value: "30/10/2026 · R$ 24,90",
    });
  });

  it("says Nenhuma when the renewal is cancelled", () => {
    const lines = paymentLines(
      plan({
        cycleMonths: 1,
        method: "card",
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
        renewalCancelled: true,
        state: "active",
      })
    );
    expect(lines?.[1]).toEqual({
      label: "Cobrança",
      value: "Mensal · R$ 24,90",
    });
    expect(lines?.[2]).toEqual({ label: "Próxima cobrança", value: "Nenhuma" });
  });

  it("shows only method and cycle in grace", () => {
    const lines = paymentLines(
      plan({
        cycleMonths: 1,
        method: "pix_automatic",
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
        state: "grace",
      })
    );
    expect(lines).toEqual([
      { label: "Como paga", value: "Pix Automático" },
      { label: "Cobrança", value: "Mensal · R$ 24,90" },
    ]);
  });
});

describe("checkout return", () => {
  it("reads the three returns and ignores anything else", () => {
    expect(checkoutReturnOf("?retorno=concluida")).toBe("concluida");
    expect(checkoutReturnOf("?retorno=cancelada")).toBe("cancelada");
    expect(checkoutReturnOf("?retorno=expirada")).toBe("expirada");
    expect(checkoutReturnOf("?retorno=outra")).toBeNull();
    expect(checkoutReturnOf("")).toBeNull();
  });

  it("moves the legacy return to the Assinatura", () => {
    expect(legacyCheckoutReturnPath("/", "?assinatura=concluida")).toBe(
      "/configuracoes?aba=assinatura&retorno=concluida"
    );
    expect(legacyCheckoutReturnPath("/sales", "?assinatura=concluida")).toBe(
      null
    );
    expect(legacyCheckoutReturnPath("/", "?assinatura=outra")).toBeNull();
  });
});

describe("waitsForProvider and abandonedCheckoutText", () => {
  it("waits on trial_setup", () => {
    expect(waitsForProvider(plan({ state: "trial_setup" }), null)).toBe(true);
  });

  it("waits on free after a completed return only", () => {
    expect(waitsForProvider(plan(), "concluida")).toBe(true);
    expect(waitsForProvider(plan(), null)).toBe(false);
    expect(waitsForProvider(plan({ state: "trialing" }), "concluida")).toBe(
      false
    );
  });

  it("says nothing was charged after an abandoned checkout", () => {
    expect(abandonedCheckoutText("cancelada", plan())).toBe(
      "O pagamento não foi feito e nada foi cobrado. Seu teste grátis continua disponível."
    );
    expect(
      abandonedCheckoutText("cancelada", plan({ trialAvailable: false }))
    ).toBe("O pagamento não foi feito e nada foi cobrado.");
  });

  it("says nothing on trialing or without an abandoned return", () => {
    expect(
      abandonedCheckoutText("cancelada", plan({ state: "trialing" }))
    ).toBeNull();
    expect(abandonedCheckoutText("concluida", plan())).toBeNull();
    expect(abandonedCheckoutText(null, plan())).toBeNull();
  });
});

describe("checkoutRefusal", () => {
  const CHECKOUT_UNCONFIRMED =
    "Não deu para confirmar se a página de pagamento foi aberta. Nada foi cobrado: toque em Atualizar e tente novamente.";

  const cases: [string, string, boolean, boolean, string][] = [
    [
      "CONFLICT",
      "already_subscribed",
      true,
      false,
      "Sua loja já tem o Pro. Atualize para ver o plano.",
    ],
    [
      "CONFLICT",
      "checkout_in_progress",
      false,
      true,
      "Outro pedido de assinatura com esse documento está em andamento. Aguarde um instante e tente novamente.",
    ],
    [
      "CONFLICT",
      "checkout_pending_confirmation",
      true,
      false,
      "Seu pagamento anterior ainda está sendo confirmado. Aguarde alguns minutos e atualize antes de começar de novo.",
    ],
    [
      "CONFLICT",
      "cycle_not_offered",
      true,
      false,
      "Essa cobrança não está mais disponível. Atualize e escolha de novo.",
    ],
    [
      "CONFLICT",
      "trial_already_used",
      true,
      false,
      "Seu teste grátis já foi usado. Atualize para assinar sem o teste.",
    ],
    [
      "CONFLICT",
      "trial_in_progress",
      true,
      false,
      "Seu teste grátis já está em andamento em outra loja. O teste vale uma vez por pessoa.",
    ],
    [
      "SERVICE_UNAVAILABLE",
      "billing_provider_unavailable",
      true,
      true,
      CHECKOUT_UNCONFIRMED,
    ],
    [
      "SERVICE_UNAVAILABLE",
      "previous_checkout_unverified",
      true,
      true,
      "Não deu para confirmar se o pagamento que você começou antes foi aprovado. Toque em Atualizar: se foi, a assinatura aparece aqui. Se não, tente novamente.",
    ],
    [
      "SERVICE_UNAVAILABLE",
      "previous_renewal_cancel_unverified",
      true,
      false,
      "A assinatura nova não começou. Não deu para confirmar o encerramento da anterior: toque em Atualizar para ver o plano antes de tentar novamente.",
    ],
    [
      "SERVICE_UNAVAILABLE",
      "billing_not_configured",
      false,
      false,
      "A assinatura pelo app não está disponível agora. Nada foi cobrado. Tente mais tarde.",
    ],
    [
      "CONFLICT",
      "command_in_progress",
      false,
      true,
      "Já tem um pedido desta loja em andamento. Espere alguns segundos e tente novamente.",
    ],
    [
      "TOO_MANY_REQUESTS",
      "billing_command_rate_limited",
      false,
      true,
      "Muitas tentativas seguidas. Espere um minuto e tente novamente.",
    ],
  ];

  it.each(cases)("%s %s", (code, reason, reread, retry, text) => {
    expect(checkoutRefusal(rpcError(code, reason))).toEqual({
      reread,
      retry,
      text,
    });
  });

  it("says the same for billing_self_service_off as for billing_not_configured", () => {
    expect(
      checkoutRefusal(rpcError("NOT_FOUND", "billing_self_service_off"))
    ).toEqual(
      checkoutRefusal(rpcError("SERVICE_UNAVAILABLE", "billing_not_configured"))
    );
  });

  it("gives each reason its own text, except the shared ones", () => {
    const texts = cases.map(
      ([code, reason]) => checkoutRefusal(rpcError(code, reason)).text
    );
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("says the same for payer_not_accepted whatever the server's message (it never tells whether the document is known)", () => {
    const withMessage = checkoutRefusal(
      rpcError("BAD_REQUEST", "payer_not_accepted", {
        message: "CPF inválido para o Pix.",
      })
    );
    const without = checkoutRefusal(
      rpcError("BAD_REQUEST", "payer_not_accepted")
    );
    expect(withMessage).toEqual(without);
    expect(without.retry).toBe(false);
    expect(without.text).toBe(
      "Não foi possível iniciar o Pix Automático com esses dados. Confira o nome, o CPF ou CNPJ e o e-mail, ou escolha o cartão."
    );
  });

  it("names the date to subscribe again after cancelling", () => {
    expect(
      checkoutRefusal(
        rpcError("CONFLICT", "renewal_cancelled_until", {
          until: "2026-11-24T03:00:00.000Z",
        })
      )
    ).toEqual({
      reread: true,
      retry: false,
      text: "Você cancelou a renovação. Dá para assinar de novo depois de 23/11/2026.",
    });
  });

  it("has a text for renewal_cancelled_until without a date", () => {
    expect(
      checkoutRefusal(rpcError("CONFLICT", "renewal_cancelled_until")).text
    ).toBe(
      "Você cancelou a renovação. Dá para assinar de novo quando o período pago terminar."
    );
  });

  it.each([
    [
      "a 503 with no reason",
      { code: "SERVICE_UNAVAILABLE", data: {}, message: "" },
    ],
    ["a 503 with no body", { code: "SERVICE_UNAVAILABLE" }],
    [
      "the server_busy of the Worker",
      rpcError("SERVICE_UNAVAILABLE", "server_busy"),
    ],
    [
      "the cut of the platform (503)",
      { ...rpcError("SERVICE_UNAVAILABLE", "platform_cut"), status: 503 },
    ],
    [
      "the cut of the platform (500)",
      { ...rpcError("INTERNAL_SERVER_ERROR", "platform_cut"), status: 500 },
    ],
  ])(
    "does not know whether the page was opened on %s, and says nothing was charged only because creating it never charges",
    (_, error) => {
      expect(checkoutRefusal(error)).toEqual({
        reread: true,
        retry: true,
        text: CHECKOUT_UNCONFIRMED,
      });
    }
  );

  it("never says the service did not answer, which blames the provider for what the screen does not know", () => {
    for (const error of [
      { code: "SERVICE_UNAVAILABLE", data: {}, message: "" },
      rpcError("SERVICE_UNAVAILABLE", "billing_provider_unavailable"),
      { ...rpcError("SERVICE_UNAVAILABLE", "platform_cut"), status: 503 },
    ]) {
      expect(checkoutRefusal(error).text).not.toContain("não respondeu");
    }
  });

  it("does not say nothing was charged when the old checkout could not be verified", () => {
    const refusal = checkoutRefusal(
      rpcError("SERVICE_UNAVAILABLE", "previous_checkout_unverified")
    );
    expect(refusal.text).not.toContain("Nada foi cobrado");
    expect(refusal.text).not.toBe(CHECKOUT_UNCONFIRMED);
  });

  it("does not say nothing changed when the old renewal's cancellation could not be confirmed", () => {
    const refusal = checkoutRefusal(
      rpcError("SERVICE_UNAVAILABLE", "previous_renewal_cancel_unverified")
    );
    expect(refusal.text).not.toContain("Nada foi cobrado");
    expect(refusal.text).not.toBe(CHECKOUT_UNCONFIRMED);
    expect(refusal.text).not.toContain("o cancelamento");
    expect(refusal.reread).toBe(true);
    expect(refusal.retry).toBe(false);
  });

  it("asks to reread on an unknown reason, with no word about a charge", () => {
    const refusal = checkoutRefusal(
      rpcError("INTERNAL_SERVER_ERROR", "something_new")
    );
    expect(refusal).toEqual({
      reread: true,
      retry: false,
      text: "Não foi possível começar a assinatura agora. Atualize e tente novamente.",
    });
    expect(refusal.text).not.toContain("cobrado");
  });

  it("asks to reread on an unknown CONFLICT", () => {
    expect(checkoutRefusal(rpcError("CONFLICT", "something_new"))).toEqual({
      reread: true,
      retry: false,
      text: "Não foi possível começar a assinatura agora. Atualize e tente novamente.",
    });
  });

  it("recognizes a connection failure and allows retry", () => {
    expect(checkoutRefusal(new TypeError("Failed to fetch"))).toEqual({
      reread: false,
      retry: true,
      text: "A conexão falhou antes da resposta. Nada foi cobrado. Confira a conexão e tente novamente.",
    });
  });
});

describe("readRefusal", () => {
  it("says only the owner can manage the subscription", () => {
    expect(
      readRefusal(rpcError("FORBIDDEN", "billing_manage_required"))
    ).toEqual({
      reread: false,
      retry: false,
      text: "Só o dono da loja pode ver e mudar a assinatura.",
    });
  });

  it("does not retry when the self-service is off", () => {
    const refusal = readRefusal(
      rpcError("NOT_FOUND", "billing_self_service_off")
    );
    expect(refusal.retry).toBe(false);
    expect(refusal.text).toBe("A assinatura não está disponível agora.");
  });

  it("retries anything else", () => {
    expect(readRefusal(new Error("boom"))).toEqual({
      reread: false,
      retry: true,
      text: "O servidor não respondeu. Nada mudou no seu plano.",
    });
  });
});

describe("date helpers", () => {
  it("writes the last second of a window in Sao Paulo", () => {
    expect(untilText("2026-10-31T02:59:59.000Z")).toBe("30/10/2026, 23:59");
  });

  it("writes the last day of an access ending at an instant", () => {
    expect(accessDateText("2026-11-24T03:00:00.000Z")).toBe("23/11/2026");
  });

  it("counts calendar days and never goes negative", () => {
    expect(daysUntil("2026-10-30", "2026-10-23")).toBe(7);
    expect(daysUntil("2026-10-23", "2026-10-30")).toBe(0);
  });
});

describe("the memory of the notice of grace (sessionStorage, by store)", () => {
  const fakeStore = () => {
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
  };
  const GRACE_FACTS = {
    accessEndsAt: "2026-10-31T03:00:00.000Z",
    limits: { goals: 1, images: 50, variants: 50 },
    nextCharge: null,
    state: "grace",
    usage: { goals: 0, images: 3, variants: 12 },
  } as const;

  it("keeps only the state, the end of the access, the day of the next charge, the variants and their limit, the store and when it was read", () => {
    const store = fakeStore();
    rememberPlanNotice("loja-a", GRACE_FACTS, 1000, store);
    expect(JSON.parse(store.values.get(PLAN_NOTICE_KEY) ?? "null")).toEqual({
      accessEndsAt: "2026-10-31T03:00:00.000Z",
      nextChargeOn: null,
      organizationId: "loja-a",
      readAt: 1000,
      state: "grace",
      variants: { max: 50, used: 12 },
    });
    expect(rememberedPlanNotice("loja-a", store)).toMatchObject({
      accessEndsAt: GRACE_FACTS.accessEndsAt,
      state: "grace",
    });
  });

  it("keeps the day of the first charge of a trial, never its amount", () => {
    const store = fakeStore();
    rememberPlanNotice(
      "loja-a",
      {
        accessEndsAt: "2026-11-10T03:00:00.000Z",
        limits: GRACE_FACTS.limits,
        nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-10" },
        state: "trialing",
        usage: GRACE_FACTS.usage,
      },
      1000,
      store
    );
    expect(store.values.get(PLAN_NOTICE_KEY)).not.toContain("24.90");
    expect(rememberedPlanNotice("loja-a", store)).toMatchObject({
      nextChargeOn: "2026-11-10",
      state: "trialing",
    });
  });

  it("keeps no variants for a plan with no limit of them, and reads a copy kept before the field as having none", () => {
    const store = fakeStore();
    rememberPlanNotice(
      "loja-a",
      { ...GRACE_FACTS, limits: { goals: null, images: null, variants: null } },
      1000,
      store
    );
    expect(rememberedPlanNotice("loja-a", store)?.variants).toBeNull();
    store.values.set(
      PLAN_NOTICE_KEY,
      JSON.stringify({
        accessEndsAt: null,
        nextChargeOn: null,
        organizationId: "loja-a",
        readAt: 1,
        state: "free",
      })
    );
    expect(rememberedPlanNotice("loja-a", store)).toMatchObject({
      state: "free",
      variants: null,
    });
    for (const variants of [
      { max: 0, used: 0 },
      { max: 50, used: -1 },
      { max: 50.5, used: 1 },
      { max: "50", used: 1 },
      "12 de 50",
    ]) {
      store.values.set(
        PLAN_NOTICE_KEY,
        JSON.stringify({
          accessEndsAt: null,
          nextChargeOn: null,
          organizationId: "loja-a",
          readAt: 1,
          state: "free",
          variants,
        })
      );
      expect(rememberedPlanNotice("loja-a", store)?.variants).toBeNull();
    }
  });

  it("a write that changes the use takes the kept count out and keeps the rest, with no read", () => {
    rememberPlanNotice("loja-a", GRACE_FACTS, 1000, null);
    expect(rememberedPlanNotice("loja-a", null)?.variants).toEqual({
      max: 50,
      used: 12,
    });
    notifyPlanUsageChanged();
    expect(rememberedPlanNotice("loja-a", null)).toMatchObject({
      accessEndsAt: GRACE_FACTS.accessEndsAt,
      readAt: 1000,
      state: "grace",
      variants: null,
    });
    clearPlanNotice(null);
  });

  it("never gives one store's plan to another", () => {
    const store = fakeStore();
    rememberPlanNotice("loja-a", GRACE_FACTS, 1000, store);
    expect(rememberedPlanNotice("loja-b", store)).toBeNull();
  });

  it("is read again once it is 5 minutes old, never read, or read 'in the future'", () => {
    expect(planNoticeIsOld(null, 0)).toBe(true);
    expect(planNoticeIsOld({ readAt: 0 }, PLAN_NOTICE_FOR_MS - 1)).toBe(false);
    expect(planNoticeIsOld({ readAt: 0 }, PLAN_NOTICE_FOR_MS)).toBe(true);
    expect(planNoticeIsOld({ readAt: 5000 }, 1000)).toBe(true);
  });

  it("refuses what is not a remembered plan", () => {
    const store = fakeStore();
    for (const value of [
      "not json",
      "42",
      JSON.stringify({ organizationId: "loja-a", readAt: "x", state: "grace" }),
      JSON.stringify({
        accessEndsAt: 1,
        nextChargeOn: null,
        organizationId: "loja-a",
        readAt: 1,
        state: "grace",
      }),
      // kept before the day of the charge was: read again
      JSON.stringify({
        accessEndsAt: null,
        organizationId: "loja-a",
        readAt: 1,
        state: "trialing",
      }),
      JSON.stringify({
        accessEndsAt: null,
        nextChargeOn: "10/11",
        organizationId: "loja-a",
        readAt: 1,
        state: "trialing",
      }),
      JSON.stringify({
        accessEndsAt: null,
        nextChargeOn: 20_261_110,
        organizationId: "loja-a",
        readAt: 1,
        state: "trialing",
      }),
    ]) {
      store.values.set(PLAN_NOTICE_KEY, value);
      expect(rememberedPlanNotice("loja-a", store)).toBeNull();
    }
  });

  it("is dropped when the session ends", () => {
    const store = fakeStore();
    rememberPlanNotice("loja-a", GRACE_FACTS, 1000, store);
    clearPlanNotice(store);
    expect(store.values.has(PLAN_NOTICE_KEY)).toBe(false);
    expect(rememberedPlanNotice("loja-a", store)).toBeNull();
  });
});

const DAY_WORD = /dia/;

describe("trialChargeDay (the trial at the foot of the menu)", () => {
  const TODAY = "2026-10-29";

  it("is the dd/mm of the first charge, in a trial only", () => {
    expect(
      trialChargeDay({ nextChargeOn: "2026-11-10", state: "trialing" }, TODAY)
    ).toBe("10/11");
    for (const state of ["active", "grace", "free", "trial_setup"] as const) {
      expect(
        trialChargeDay({ nextChargeOn: "2026-11-10", state }, TODAY)
      ).toBeNull();
    }
  });

  it("is nothing without a charge to come (the renewal was cancelled)", () => {
    expect(
      trialChargeDay({ nextChargeOn: null, state: "trialing" }, TODAY)
    ).toBeNull();
  });

  it("is the day itself on the day of the charge, and nothing once it is past", () => {
    const trial = { nextChargeOn: "2026-10-29", state: "trialing" } as const;
    expect(trialChargeDay(trial, "2026-10-29")).toBe("29/10");
    expect(trialChargeDay(trial, "2026-10-30")).toBeNull();
  });

  it("never says a count of days (AS-3, AC-12)", () => {
    const text = trialChargeDay(
      { nextChargeOn: "2026-11-01", state: "trialing" },
      TODAY
    );
    expect(text).toBe("01/11");
    expect(text).not.toMatch(DAY_WORD);
  });
});

describe("usageRows", () => {
  const overOf = (view: BillingPlanView) =>
    Object.fromEntries(usageRows(view).map((row) => [row.id, row.over]));

  it("flags a use above the limit on any plan, the Pro included", () => {
    const pro = plan({
      limits: { goals: 3, images: 5000, variants: 2000 },
      state: "active",
      usage: { goals: 4, images: 5000, variants: 12 },
    });
    // at the limit is not above it
    expect(overOf(pro)).toEqual({
      goals: true,
      images: false,
      variants: false,
    });
    expect(
      overOf(plan({ usage: { goals: 2, images: 12, variants: 62 } }))
    ).toEqual({ goals: true, images: false, variants: true });
  });

  it("never flags a measure without a limit, and keeps its number", () => {
    const view = plan({
      limits: { goals: null, images: 30, variants: null },
      usage: { goals: 9, images: 12, variants: 700 },
    });
    expect(overOf(view)).toEqual({
      goals: false,
      images: false,
      variants: false,
    });
    expect(usageRows(view).find((row) => row.id === "goals")).toMatchObject({
      limit: null,
      used: 9,
    });
  });
});

describe("safeProviderUrl", () => {
  it.each([
    "https://asaas.com/i/abc",
    "https://www.asaas.com/c/abc",
    "https://sandbox.asaas.com/i/abc",
    "https://app.woovi-sandbox.com/pay/e2e",
    "https://woovi.com/pay/x",
    "https://openpix.com.br/pay/x",
  ])("opens %s", (url) => {
    expect(safeProviderUrl(url)).toBe(url);
  });

  it.each([
    "http://asaas.com/i/abc",
    "https://evil.example/i/abc",
    "https://asaas.com.evil.example/i/abc",
    "https://evilasaas.com/i/abc",
    "https://asaas.com@evil.example/i",
    "https://user:pass@asaas.com/i",
    "https://asaas.com:8443/i",
    "javascript:alert(1)",
    "not a url",
    "",
  ])("refuses %s", (url) => {
    expect(safeProviderUrl(url)).toBeNull();
  });

  it("refuses no address", () => {
    expect(safeProviderUrl(null)).toBeNull();
  });
});

describe("planNoticeRetryDelayMs", () => {
  it("doubles from 1 min and stops at 10 min", () => {
    expect(
      [1, 2, 3, 4, 5, 6, 20].map((failures) => planNoticeRetryDelayMs(failures))
    ).toEqual([60_000, 120_000, 240_000, 480_000, 600_000, 600_000, 600_000]);
  });
});

describe("the wait after failed reads of the notice, by store", () => {
  const MINUTE = 60_000;
  const T0 = Date.parse("2026-10-28T15:00:00.000Z");

  it("counts the failures of a store, the wait doubling from its first minute", () => {
    let backoff = noPlanReadBackoff("store-a");
    backoff = planReadFailed(backoff, "store-a", T0);
    expect(backoff).toEqual({
      failures: 1,
      organizationId: "store-a",
      retryAt: T0 + MINUTE,
    });
    backoff = planReadFailed(backoff, "store-a", T0 + MINUTE);
    expect(backoff.retryAt).toBe(T0 + 3 * MINUTE);
    expect(planReadSucceeded(backoff, "store-a")).toEqual(
      noPlanReadBackoff("store-a")
    );
  });

  it("does not carry the wait of store A to store B: B reads on the next minute", () => {
    let backoff = noPlanReadBackoff("store-a");
    backoff = planReadFailed(backoff, "store-a", T0);
    backoff = planReadFailed(backoff, "store-a", T0 + MINUTE);
    // A is waiting until T0 + 3 min; the screen switches to B at T0 + 1 min
    const switchedAt = T0 + MINUTE;
    expect(backoff.retryAt).toBeGreaterThan(switchedAt + MINUTE);
    backoff = planReadBackoffFor(backoff, "store-b");
    expect(backoff).toEqual(noPlanReadBackoff("store-b"));
    expect(backoff.retryAt).toBeLessThanOrEqual(switchedAt + MINUTE);
    expect(backoff.failures).toBe(0);
  });

  it("keeps the wait while the store stays the same", () => {
    const backoff = planReadFailed(noPlanReadBackoff("store-a"), "store-a", T0);
    expect(planReadBackoffFor(backoff, "store-a")).toBe(backoff);
  });

  it("ignores the late answer of a read of store A after the switch to B", () => {
    const afterSwitch = planReadFailed(
      noPlanReadBackoff("store-b"),
      "store-b",
      T0
    );
    // a late success of A does not clear B's wait, and a late failure of A does not add to it
    expect(planReadSucceeded(afterSwitch, "store-a")).toBe(afterSwitch);
    expect(planReadFailed(afterSwitch, "store-a", T0 + 5 * MINUTE)).toBe(
      afterSwitch
    );
  });
});

describe("the reads of the notice in flight, by store", () => {
  it("does not hold store B back while the read of store A is on its way", () => {
    const reads = planReadStarted(noPlanReadsInFlight, "store-a");
    expect(planReadInFlight(reads, "store-a")).toBe(true);
    expect(planReadInFlight(reads, "store-b")).toBe(false);
  });

  it("frees only its own store when a read ends", () => {
    let reads = planReadStarted(noPlanReadsInFlight, "store-a");
    reads = planReadStarted(reads, "store-b");
    reads = planReadEnded(reads, "store-a");
    expect(planReadInFlight(reads, "store-a")).toBe(false);
    expect(planReadInFlight(reads, "store-b")).toBe(true);
  });

  it("keeps the same store from starting two reads at once, until the first ends", () => {
    const reads = planReadStarted(noPlanReadsInFlight, "store-a");
    expect(planReadInFlight(reads, "store-a")).toBe(true);
    expect(planReadInFlight(planReadEnded(reads, "store-a"), "store-a")).toBe(
      false
    );
  });

  it("leaves the set it was given untouched", () => {
    const reads = planReadStarted(noPlanReadsInFlight, "store-a");
    planReadEnded(reads, "store-a");
    planReadStarted(reads, "store-b");
    expect([...reads]).toEqual(["store-a"]);
    expect([...noPlanReadsInFlight]).toEqual([]);
  });
});
