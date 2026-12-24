// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OfferCard } from "./subscription-offer";

const PLAN: BillingPlanView = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 3, images: 50, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [{ amount: "24.90", cycleMonths: 1 }],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 26 },
};

type Props = ComponentProps<typeof OfferCard>;

const onStart = vi.fn();
const onEdit = vi.fn();
const CARD = /^Cartão/;
const PIX = /^Pix Automático/;
const ERRORS = [
  "Informe o nome de quem paga, como no banco.",
  "Informe um CPF ou CNPJ válido.",
  "Informe um e-mail válido.",
];
const LABELS = ["Nome", "CPF ou CNPJ", "E-mail"];

const PROPS: Props = {
  now: new Date("2026-11-20T15:00:00.000Z"),
  onEdit,
  online: true,
  onReread: () => undefined,
  onStart,
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  payerDefaults: { email: "", name: "" },
  pending: false,
  plan: PLAN,
  refusal: null,
};

const radio = (name: RegExp) => screen.getByRole("radio", { name });
const field = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const submit = () =>
  document.querySelector('button[type="submit"]') as HTMLButtonElement;
const shownErrors = () => ERRORS.filter((text) => screen.queryByText(text));

function openPix(props: Partial<Props> = {}) {
  render(<OfferCard {...PROPS} {...props} />);
  fireEvent.click(radio(PIX));
}

afterEach(() => {
  cleanup();
  onStart.mockReset();
  onEdit.mockReset();
});

describe("os dados de quem paga são conferidos antes do pedido", () => {
  it("com tudo vazio nada é pedido, cada campo diz o que falta, fica inválido e o foco vai ao primeiro da tela", () => {
    openPix();
    fireEvent.click(submit());
    expect(onStart).not.toHaveBeenCalled();
    expect(shownErrors()).toEqual(ERRORS);
    for (const label of LABELS) {
      expect(field(label).getAttribute("aria-invalid")).toBe("true");
    }
    expect(document.activeElement).toBe(field("Nome"));
  });

  it("digitar num campo tira os avisos e avisa a tela de que a recusa anterior ficou velha", () => {
    openPix();
    fireEvent.click(submit());
    onEdit.mockReset();
    type("Nome", "Maria Pagadora");
    expect(shownErrors()).toEqual([]);
    expect(field("Nome").getAttribute("aria-invalid")).toBeNull();
    expect(onEdit).toHaveBeenCalled();
  });

  it("trocar a forma de pagamento tira os avisos e a recusa anterior; voltar ao Pix começa sem eles", () => {
    openPix();
    fireEvent.click(submit());
    onEdit.mockReset();
    fireEvent.click(radio(CARD));
    expect(onEdit).toHaveBeenCalled();
    fireEvent.click(radio(PIX));
    expect(shownErrors()).toEqual([]);
  });
});

describe("o que o botão pede", () => {
  it.each([true, false])(
    "o teste grátis vai no pedido como o plano diz: %s",
    (trialAvailable) => {
      render(<OfferCard {...PROPS} plan={{ ...PLAN, trialAvailable }} />);
      fireEvent.click(submit());
      expect(onStart).toHaveBeenCalledExactlyOnceWith({
        cycleMonths: 1,
        method: "card",
        trial: trialAvailable,
      });
    }
  );

  it("sem conexão o toque no botão não começa a assinatura", () => {
    render(<OfferCard {...PROPS} online={false} />);
    fireEvent.click(submit());
    expect(onStart).not.toHaveBeenCalled();
  });
});
