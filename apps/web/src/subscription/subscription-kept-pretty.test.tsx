import type { BillingPlanView } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanCard } from "./subscription-parts";

const PLAN: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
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
  usage: { goals: 1, images: 12, variants: 26 },
};

const HEADLINE = { badge: null, support: null, title: "Plano Free" };

const KEPT_TEXT =
  "O que a sua loja já guardou: 47 vendas, 18 produtos e 3 meses de histórico. Seus dados não são apagados.";

function keptParagraphClasses(plan: BillingPlanView): string[] {
  const html = renderToStaticMarkup(
    <PlanCard headline={HEADLINE} plan={plan} />
  );
  const paragraphs = [
    ...html.matchAll(/<p class="([^"]*)">([^<]*)<\/p>/g),
  ].filter((found) => found[2] === KEPT_TEXT);
  return paragraphs.map((found) => found[1] ?? "");
}

describe("a frase do que a loja guardou na Assinatura", () => {
  it("mantém o texto e text-pretty, para 'apagados.' não ficar sozinho na última linha", () => {
    const classes = keptParagraphClasses(PLAN);
    expect(classes).toHaveLength(1);
    expect(classes[0]?.split(" ")).toContain("text-pretty");
  });

  it("no plano Pro ativo também", () => {
    const classes = keptParagraphClasses({
      ...PLAN,
      accessEndsAt: "2027-01-20T15:00:00.000Z",
      cycleMonths: 1,
      method: "card",
      state: "active",
    });
    expect(classes).toHaveLength(1);
    expect(classes[0]?.split(" ")).toContain("text-pretty");
  });
});
