// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REFUND_WINDOW_DAYS } from "@polaris/domain/billing/plan-view";
import { OfferCard } from "./subscription-offer";
import { METHOD_NAMES } from "./subscription-model";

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
  usage: { goals: 4, images: 12, variants: 26 },
};

const REREAD_TEXT = "Sua loja já tem o Pro. Atualize para ver o plano.";
const PLAIN_TEXT =
  "A conexão falhou antes da resposta. Nada foi cobrado. Confira a conexão e tente novamente.";
const noop = () => undefined;

function renderOffer(
  refusal: { reread: boolean; retry: boolean; text: string } | null,
  onReread: () => void = noop,
  plan: BillingPlanView = PLAN
) {
  return render(
    <OfferCard
      now={new Date("2026-11-20T15:00:00.000Z")}
      onEdit={noop}
      onReread={onReread}
      onStart={noop}
      online
      organizationId="org_1"
      payerDefaults={{ email: "dono@loja.test", name: "Dono" }}
      pending={false}
      plan={plan}
      refusal={refusal}
    />
  );
}

const descriptionOf = (alert: Element) =>
  alert.querySelector('[data-slot="alert-description"]');

afterEach(cleanup);

describe("a recusa da oferta do Pro", () => {
  it("sem recusa não há aviso", () => {
    renderOffer(null);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("com Atualizar: aviso de erro com o círculo, a frase quebrando em qualquer ponto e o botão em linha própria que relê o plano", () => {
    const onReread = vi.fn();
    renderOffer({ reread: true, retry: false, text: REREAD_TEXT }, onReread);
    const alert = screen.getByRole("alert");
    expect(alert.getAttribute("data-slot")).toBe("alert");
    expect(alert.querySelector("svg.lucide-circle-alert")).not.toBeNull();
    expect(alert.querySelector("svg.lucide-triangle-alert")).toBeNull();
    const description = descriptionOf(alert);
    expect(description?.className).toContain("[overflow-wrap:anywhere]");
    expect(description?.className).toContain("grid justify-items-start");
    expect(description?.textContent).toContain(REREAD_TEXT);
    const reread = screen.getByRole("button", { name: "Atualizar" });
    expect(alert.contains(reread)).toBe(true);
    fireEvent.click(reread);
    expect(onReread).toHaveBeenCalledTimes(1);
  });

  it("sem Atualizar: só a frase no aviso de erro, sem botão e sem a grade da linha própria", () => {
    renderOffer({ reread: false, retry: true, text: PLAIN_TEXT });
    const alert = screen.getByRole("alert");
    expect(alert.querySelector("svg.lucide-circle-alert")).not.toBeNull();
    const description = descriptionOf(alert);
    expect(description?.textContent).toBe(PLAIN_TEXT);
    expect(description?.className).toContain("[overflow-wrap:anywhere]");
    expect(description?.className).not.toContain("justify-items-start");
    expect(alert.querySelector("button")).toBeNull();
  });
});

describe("os grupos de escolha da oferta do Pro", () => {
  it("cada grupo tem rótulo visível que é o seu nome acessível, e os dois marcados ficam um em cada grupo", () => {
    renderOffer(null);
    const cycle = screen.getByRole("radiogroup", { name: "Cobrança" });
    const method = screen.getByRole("radiogroup", { name: "Como pagar" });
    expect(screen.getByText("Cobrança").tagName).toBe("LEGEND");
    expect(screen.getByText("Como pagar").tagName).toBe("LEGEND");
    expect(within(cycle).getAllByRole("radio")).toHaveLength(2);
    expect(within(method).getAllByRole("radio")).toHaveLength(2);
    expect(within(cycle).getByRole("radio", { checked: true })).toBeTruthy();
    expect(within(method).getByRole("radio", { checked: true })).toBeTruthy();
  });

  it("o espaço entre os grupos é maior que o de dentro de cada um", () => {
    renderOffer(null);
    const cycle = screen.getByRole("radiogroup", { name: "Cobrança" });
    const method = screen.getByRole("radiogroup", { name: "Como pagar" });
    const between = cycle.closest("fieldset")?.parentElement;
    expect(between).toBe(method.closest("fieldset")?.parentElement);
    expect(between?.className).toContain("gap-6");
    expect(cycle.className).toContain("gap-3");
  });

  it("o preço de cada ciclo sai em mono e o da primeira cobrança, dentro da frase, em Geist com tabular-nums", () => {
    renderOffer(null);
    const price = Array.from(
      screen
        .getByRole("radiogroup", { name: "Cobrança" })
        .querySelectorAll<HTMLElement>("[data-money]")
    ).find((element) => element.textContent === "R$ 24,90");
    expect(price?.className).toContain("font-mono");
    const terms = screen.getByTestId("subscription-terms");
    const charge = within(terms).getByText("R$ 24,90");
    expect(charge.className).toContain("tabular-nums");
    expect(charge.className).not.toContain("font-mono");
    expect(terms.textContent).toContain(
      "A primeira cobrança, de R$ 24,90, é em"
    );
  });
});

describe("a frase do prazo de desistência na oferta do Pro", () => {
  const REFUND_SENTENCE =
    "Depois da primeira cobrança você ainda pode desistir em até 7 dias e receber o valor de volta.";
  const refundLine = () =>
    within(screen.getByTestId("subscription-terms")).queryByText((content) =>
      content.startsWith("Depois da primeira cobrança")
    );

  it("no cartão com teste grátis a frase sai inteira, com o prazo da regra de negócio e um espaço só", () => {
    renderOffer(null);
    expect(refundLine()?.textContent).toBe(REFUND_SENTENCE);
    expect(refundLine()?.textContent).toContain(
      `até ${REFUND_WINDOW_DAYS} dias`
    );
  });

  it("no Pix a frase não aparece", () => {
    renderOffer(null, noop, {
      ...PLAN,
      offer: { ...PLAN.offer, methods: ["pix_automatic"] },
    });
    const chosen = within(
      screen.getByRole("radiogroup", { name: "Como pagar" })
    ).getByRole("radio", { checked: true });
    expect(chosen.closest("label")?.textContent).toContain(
      METHOD_NAMES.pix_automatic
    );
    expect(refundLine()).toBeNull();
  });

  it("sem teste grátis a frase não aparece", () => {
    renderOffer(null, noop, { ...PLAN, trialAvailable: false });
    expect(refundLine()).toBeNull();
  });
});
