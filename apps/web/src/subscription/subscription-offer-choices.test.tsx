// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ComponentProps, useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "../lib/unsent-work";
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
  trialAvailable: false,
  usage: { goals: 1, images: 12, variants: 26 },
};

type Props = ComponentProps<typeof OfferCard>;

const onStart = vi.fn();
const noop = () => undefined;
const CARD = /^Cartão/;
const PIX = /^Pix Automático/;
const YEARLY = /^Anual/;
const UNAVAILABLE =
  "A assinatura do Pro não está disponível agora. Nada muda no seu plano.";

const PROPS: Props = {
  now: new Date("2026-11-20T15:00:00.000Z"),
  onEdit: noop,
  online: true,
  onReread: noop,
  onStart,
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  payerDefaults: { email: "", name: "" },
  pending: false,
  plan: PLAN,
  refusal: null,
};

/** The page passes new props to the same card: the test does it with the button outside. */
function Harness({ first, next }: { first: Props; next: Partial<Props> }) {
  const [changed, setChanged] = useState(false);
  const apply = useCallback(() => setChanged(true), []);
  return (
    <>
      <button onClick={apply} type="button">
        mudar
      </button>
      <OfferCard {...first} {...(changed ? next : {})} />
    </>
  );
}

function open(first: Partial<Props> = {}, next: Partial<Props> = {}) {
  return render(<Harness first={{ ...PROPS, ...first }} next={next} />);
}

const change = () => fireEvent.click(screen.getByText("mudar"));
const radio = (name: RegExp) => screen.getByRole("radio", { name });
const field = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const submit = () =>
  document.querySelector('button[type="submit"]') as HTMLButtonElement;

afterEach(() => {
  cleanup();
  onStart.mockReset();
});

describe("a escolha feita na oferta do Pro é a que vai para o pagamento", () => {
  it("escolher o ciclo anual marca o anual e começa a assinatura de 12 meses", () => {
    open();
    fireEvent.click(radio(YEARLY));
    expect(radio(YEARLY).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(submit());
    expect(onStart).toHaveBeenCalledExactlyOnceWith({
      cycleMonths: 12,
      method: "card",
      trial: false,
    });
  });

  it("quando o plano relido já não oferece o Pix escolhido, a tela volta ao cartão e não pede os dados de quem paga", () => {
    open(
      {},
      { plan: { ...PLAN, offer: { ...PLAN.offer, methods: ["card"] } } }
    );
    fireEvent.click(radio(PIX));
    change();
    expect(screen.queryByText("Quem paga")).toBeNull();
    expect(radio(CARD).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(submit());
    expect(onStart).toHaveBeenCalledExactlyOnceWith({
      cycleMonths: 1,
      method: "card",
      trial: false,
    });
  });

  it("sem forma de pagamento no servidor a oferta diz que não está disponível, sem botão que não faz nada", () => {
    open({ plan: { ...PLAN, offer: { ...PLAN.offer, methods: [] } } });
    expect(screen.getByText(UNAVAILABLE)).toBeTruthy();
    expect(submit()).toBeNull();
  });
});

describe("os dados de quem paga digitados na oferta", () => {
  const session = { email: "sessao@loja.test", name: "Nome da Sessão" };

  it("o nome e o e-mail da sessão que chegam depois não apagam o que a pessoa digitou", () => {
    open({}, { payerDefaults: session });
    fireEvent.click(radio(PIX));
    type("Nome", "Maria Pagadora");
    type("E-mail", "maria@banco.test");
    change();
    expect(field("Nome").value).toBe("Maria Pagadora");
    expect(field("E-mail").value).toBe("maria@banco.test");
  });

  it("o que ficou vazio é preenchido com o nome e o e-mail da sessão", () => {
    open({}, { payerDefaults: session });
    fireEvent.click(radio(PIX));
    change();
    expect(field("Nome").value).toBe(session.name);
    expect(field("E-mail").value).toBe(session.email);
  });

  it.each([
    ["CPF ou CNPJ", "529.982.247-25"],
    ["E-mail", "maria@banco.test"],
  ])(
    "%s digitado conta como trabalho não enviado, que a troca de versão do app espera",
    (label, value) => {
      open();
      fireEvent.click(radio(PIX));
      expect(hasUnsentWork()).toBe(false);
      type(label, value);
      expect(hasUnsentWork()).toBe(true);
    }
  );
});

describe("enquanto o pedido está a caminho", () => {
  it.each([
    ["o cartão", "Abrindo…", CARD],
    ["o Pix Automático", "Gerando o código…", PIX],
  ])("com %s o botão diz %s", (_name, label, method) => {
    open({}, { pending: true });
    fireEvent.click(radio(method));
    change();
    expect(submit().textContent).toBe(label);
  });

  it("os campos de quem paga ficam desligados", () => {
    open({}, { pending: true });
    fireEvent.click(radio(PIX));
    expect(field("Nome").disabled).toBe(false);
    change();
    expect(field("Nome").disabled).toBe(true);
    expect(field("CPF ou CNPJ").disabled).toBe(true);
    expect(field("E-mail").disabled).toBe(true);
  });
});
