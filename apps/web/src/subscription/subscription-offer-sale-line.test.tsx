// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { OFFER_TITLE_ID, PlanCard, ProTeaser } from "./subscription-parts";

const PLAN: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 50, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [
      { amount: "249.00", cycleMonths: 12 },
      { amount: "24.90", cycleMonths: 1 },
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
  usage: { goals: 1, images: 12, variants: 60 },
};

const HEADLINE = { badge: null, support: null, title: "Plano Free" };
const SALE_LINE = /No plano mensal, o Pro custa/;
const BADGE = /<span data-slot="badge"[^>]*>([^<]*)<\/span>/g;

afterEach(cleanup);

describe("o uso do plano Free", () => {
  it("diz 'no limite' com texto quando o uso é igual ao limite, e 'acima do limite' só quando passa", () => {
    const html = renderToStaticMarkup(
      <PlanCard headline={HEADLINE} plan={PLAN} />
    );
    expect([...html.matchAll(BADGE)].map((found) => found[1])).toEqual([
      "acima do limite",
      "no limite",
    ]);
    expect(html).toContain("Metas em andamento: 1 de 1, no limite");
    expect(html).toContain("Variantes: 60 de 50, acima do limite");
    expect(html).not.toContain("Imagens: 12 de 50, no limite");
  });
});

describe("a frase de venda sob o uso", () => {
  it("diz o preço mensal, mesmo com o ciclo anual primeiro no catálogo", () => {
    render(<ProTeaser plan={PLAN} />);
    expect(screen.getByText(SALE_LINE).textContent).toBe(
      "No plano mensal, o Pro custa R$ 24,90 por mês."
    );
  });

  it("Ver o Pro leva o foco ao título da oferta", () => {
    const title = document.createElement("h2");
    title.id = OFFER_TITLE_ID;
    document.body.append(title);
    title.scrollIntoView = () => undefined;
    render(<ProTeaser plan={PLAN} />);
    fireEvent.click(screen.getByRole("button", { name: "Ver o Pro" }));
    expect(document.activeElement).toBe(title);
    title.remove();
  });

  it("o título só tem tabindex enquanto tem o foco: sai quando o foco sai", () => {
    const title = document.createElement("h2");
    title.id = OFFER_TITLE_ID;
    const other = document.createElement("button");
    document.body.append(title, other);
    title.scrollIntoView = () => undefined;
    render(<ProTeaser plan={PLAN} />);
    fireEvent.click(screen.getByRole("button", { name: "Ver o Pro" }));
    expect(document.activeElement).toBe(title);
    expect(title.getAttribute("tabindex")).toBe("-1");
    other.focus();
    expect(title.hasAttribute("tabindex")).toBe(false);
    title.remove();
    other.remove();
  });

  it("um título que já tinha tabindex o mantém depois do foco", () => {
    const title = document.createElement("h2");
    title.id = OFFER_TITLE_ID;
    title.setAttribute("tabindex", "0");
    const other = document.createElement("button");
    document.body.append(title, other);
    title.scrollIntoView = () => undefined;
    render(<ProTeaser plan={PLAN} />);
    fireEvent.click(screen.getByRole("button", { name: "Ver o Pro" }));
    other.focus();
    expect(title.getAttribute("tabindex")).toBe("0");
    title.remove();
    other.remove();
  });

  it("sem preço mensal no catálogo não afirma preço nenhum", () => {
    const { container } = render(
      <ProTeaser
        plan={{
          ...PLAN,
          offer: {
            ...PLAN.offer,
            prices: [{ amount: "249.00", cycleMonths: 12 }],
          },
        }}
      />
    );
    expect(container.textContent).toBe("");
  });

  it("sem método de pagamento no servidor a oferta não existe, e a frase também não", () => {
    const { container } = render(
      <ProTeaser plan={{ ...PLAN, offer: { ...PLAN.offer, methods: [] } }} />
    );
    expect(container.textContent).toBe("");
  });
});
