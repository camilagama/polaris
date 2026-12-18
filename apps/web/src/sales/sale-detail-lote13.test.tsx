// @vitest-environment happy-dom
import type { SaleDetailReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

import { ConfirmedDetails } from "./confirmed-sale-parts";
import {
  CUSTOMER_HISTORY_TITLE,
  CustomerHistory,
  type SaleCustomerLink,
} from "./sale-customer-panel";
import { NO_RULE_TEXT, saleDateDetails } from "./sale-form-model";
import { SaleActionsMenu, type SaleActionsOffer } from "./sale-actions-menu";
import { ReadyDetailTop } from "./sale-detail-page";
import { historyListTitle, saleDetailView } from "./sale-history-model";
import { emptyHistoryFilters } from "./sale-history-model";

const ID = "00000000-0000-4000-8000-000000000070";
const CANCEL_ITEM = /^Cancelar venda/;
const VERSION_MARK = /\bv1\b/;
const TEXT_PRETTY = /\btext-pretty\b/;
const FIRST_DL_CLASS = /<dl class="[^"]*"/;
const FIRST_DD_CLASS = /<dd class="[^"]*"/;

function detail(
  overrides: { cancelled?: boolean; returned?: boolean } = {}
): SaleDetailReadModel {
  return {
    cancellation: overrides.cancelled
      ? {
          cancelledAt: "2026-06-11T12:00:00.000Z",
          cancelledBy: "user_1",
          commandId: "00000000-0000-4000-8000-000000000080",
          id: "00000000-0000-4000-8000-000000000081",
          reasonCode: "other",
          reasonNote: "Cliente desistiu",
          saleId: ID,
        }
      : null,
    customer: { customerId: null, version: 0 },
    returnSummary: [],
    returns: overrides.returned
      ? [
          {
            commandId: "00000000-0000-4000-8000-000000000110",
            id: "00000000-0000-4000-8000-000000000111",
            items: [{ position: 0, restockedQuantity: 1, returnedQuantity: 1 }],
            reasonCode: "defective" as const,
            reasonNote: null,
            returnedAt: "2026-06-10T13:00:00.000Z",
            returnedBy: "user_1",
            saleId: ID,
          },
        ]
      : [],
    sale: {
      adjustments: [],
      items: [
        {
          chargedUnitPrice: "49.90",
          listedUnitPrice: "55.00",
          position: 0,
          productId: "00000000-0000-4000-8000-000000000050",
          productLabel: "Camiseta",
          quantity: 2,
          unitCost: null,
          variantId: "00000000-0000-4000-8000-000000000051",
        },
      ],
      payment: {
        amount: "99.80",
        anticipationFee: {
          amount: "0.00",
          fixedAmount: null,
          mode: "not_applicable",
          percentage: null,
        },
        anticipationRequested: false,
        expectedSettlementDays: null,
        installmentPlan: null,
        installments: null,
        method: "pix",
        paymentProfileId: null,
        paymentProfileName: null,
        paymentProfileRuleId: null,
        paymentProfileVersion: null,
        processingFee: {
          amount: null,
          fixedAmount: null,
          mode: "unknown",
          percentage: null,
        },
      },
      sale: {
        commandId: "00000000-0000-4000-8000-000000000060",
        confirmedAt: "2026-06-10T12:00:01.000Z",
        currency: "BRL",
        id: ID,
        occurredAt: "2026-06-10T12:00:00.000Z",
        occurredOn: "2026-06-10",
        recordedAt: "2026-06-10T12:00:00.500Z",
      },
      totals: {
        discountTotal: "0.00",
        freightTotal: "0.00",
        paymentSurchargeTotal: "0.00",
        subtotal: "99.80",
        surchargeTotal: "0.00",
        totalDue: "99.80",
      },
    },
  };
}

const top = (view: SaleDetailReadModel) =>
  renderToStaticMarkup(<ReadyDetailTop detail={view} refreshing={false} />);

afterEach(cleanup);

describe("a venda cancelada no Detalhe", () => {
  it("o aviso vermelho sai: o cartão com a data e o motivo é neutro e o vermelho fica só no selo", () => {
    const html = top(detail({ cancelled: true }));
    expect(html).toContain('data-slot="inset-block"');
    expect(html).toContain("Cancelada em");
    expect(html).toContain("Motivo");
    expect(html).not.toContain('data-slot="alert"');
    const card = html.slice(
      html.indexOf('data-slot="inset-block"'),
      html.indexOf("</dl>", html.indexOf('data-slot="inset-block"'))
    );
    expect(card).not.toContain("destructive");
    expect(html).toContain('data-variant="destructive"');
  });
});

describe("a venda cancelada e o recibo sem palavra sozinha na última linha", () => {
  const NOTE_END = "Não dá para desfazer o\u00A0cancelamento.";

  it('o aviso prende "cancelamento." à palavra de antes com espaço sem quebra', () => {
    const html = top(detail({ cancelled: true }));
    expect(html).toContain(NOTE_END);
    expect(html).not.toContain("desfazer o cancelamento.");
  });

  it("as linhas do cancelamento (Estoque entre elas) ficam num <dl> com text-pretty", () => {
    const html = top(detail({ cancelled: true }));
    const card = html.slice(html.indexOf('role="note"'));
    expect(card.match(FIRST_DL_CLASS)?.[0]).toMatch(TEXT_PRETTY);
  });

  it("o valor de cada linha do recibo (o Prazo estimado) leva text-pretty", () => {
    const html = renderToStaticMarkup(
      <ConfirmedDetails
        block="payment"
        details={[
          {
            label: "Prazo",
            tone: "plain",
            value: "1 dia (estimativa, não é a data do recebimento)",
          },
        ]}
        receipt
      />
    );
    expect(html.match(FIRST_DD_CLASS)?.[0]).toMatch(TEXT_PRETTY);
  });
});

describe("a venda com devolução e o item Cancelar venda", () => {
  const offer: SaleActionsOffer = {
    cancel: false,
    cancelBlockedReason: "A venda já tem devoluções",
    choose: null,
    linking: false,
    remove: false,
    return: true,
  };

  it("a página não traz mais o aviso solto: o motivo vem do menu", () => {
    const html = top(detail({ returned: true }));
    expect(html).not.toContain("já tem devoluções");
    expect(saleDetailView(detail({ returned: true })).cancelBlockedReason).toBe(
      "A venda já tem devoluções"
    );
  });

  it("o item fica no menu, desligado, com o motivo na linha de apoio, e não abre nada", async () => {
    const onAction = vi.fn();
    render(
      <SaleActionsMenu
        offer={offer}
        onAction={onAction}
        online
        triggerRef={null}
      />
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Ações" }));
    const item = screen.getByRole("menuitem", { name: CANCEL_ITEM });
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.textContent).toContain("A venda já tem devoluções");
    await user.click(item);
    expect(onAction).not.toHaveBeenCalled();
  });

  it("só o motivo basta para o botão Ações existir", () => {
    render(
      <SaleActionsMenu
        offer={{ ...offer, return: false }}
        onAction={vi.fn()}
        online
        triggerRef={null}
      />
    );
    expect(screen.getByRole("button", { name: "Ações" })).toBeTruthy();
  });

  it("a venda que se pode cancelar não leva motivo nenhum", async () => {
    render(
      <SaleActionsMenu
        offer={{ ...offer, cancel: true, cancelBlockedReason: null }}
        onAction={vi.fn()}
        online
        triggerRef={null}
      />
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Ações" }));
    const item = screen.getByRole("menuitem", { name: "Cancelar venda" });
    expect(item.getAttribute("aria-disabled")).toBeNull();
  });
});

describe("os dois horários do registro numa linha discreta", () => {
  const dates = {
    confirmedAt: "2026-05-10T12:00:00.000Z",
    occurredAt: "2026-05-10T11:00:00.000Z",
    occurredOn: "2026-05-10",
    recordedAt: "2026-05-10T11:59:00.000Z",
  };

  it("a data da venda fica no bloco, e a gravação e a confirmação vão juntas, em texto atenuado", () => {
    const html = renderToStaticMarkup(
      <ConfirmedDetails block="dates" details={saleDateDetails(dates)} />
    );
    const quiet = html.slice(html.indexOf('<dl class="flex flex-wrap gap-x-4'));
    expect(html.indexOf("Data da venda")).toBeLessThan(
      html.indexOf("data-quiet-rows")
    );
    expect(quiet).toContain("Registrada no aparelho");
    expect(quiet).toContain("Confirmada no Polaris");
    expect(quiet).toContain("text-muted-foreground");
    expect(html.match(/data-quiet-rows/g)).toHaveLength(1);
  });

  it("sem a gravação do aparelho só a confirmação fica na linha", () => {
    const html = renderToStaticMarkup(
      <ConfirmedDetails
        block="dates"
        details={saleDateDetails({ ...dates, recordedAt: null })}
      />
    );
    expect(html).not.toContain("Registrada no aparelho");
    expect(html).toContain("Confirmada no Polaris");
  });
});

describe("a frase da regra de pagamento", () => {
  it("é uma só para a venda sem regra aplicada", () => {
    expect(NO_RULE_TEXT).toBe("Nenhuma regra aplicada");
  });
});

describe("o título da lista do Histórico", () => {
  it("é Vendas sem período e Vendas do período com as duas pontas", () => {
    expect(historyListTitle(emptyHistoryFilters)).toBe("Vendas");
    expect(
      historyListTitle({
        ...emptyHistoryFilters,
        from: "2026-10-01",
        to: "2026-10-14",
      })
    ).toBe("Vendas do período");
    expect(
      historyListTitle({ ...emptyHistoryFilters, from: "2026-10-01" })
    ).toBe("Vendas");
  });
});

describe("o histórico do cliente da venda", () => {
  const link = {
    history: [
      {
        actionLabel: "Cliente associado",
        dateText: "14/10/2026,\u00A010:03",
        key: "v1",
        text: "Cliente associado: Ângela Souza",
        version: 1,
      },
    ],
  } as unknown as SaleCustomerLink;

  it("a linha começa pela data, sem o número de versão", () => {
    const html = renderToStaticMarkup(<CustomerHistory framed link={link} />);
    expect(html).not.toMatch(VERSION_MARK);
    expect(html.indexOf("14/10/2026,\u00A010:03")).toBeLessThan(
      html.indexOf("Cliente associado: Ângela Souza")
    );
  });

  it("o título é o mesmo no painel e no Detalhe, sem a palavra atribuição", () => {
    expect(CUSTOMER_HISTORY_TITLE).toBe("Histórico do cliente da venda");
    expect(CUSTOMER_HISTORY_TITLE).not.toContain("atribuição");
  });
});
