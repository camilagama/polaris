import type { SaleListEntryReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListTotalFooter } from "@/ui/list-total-footer";
import { SaleHistoryList } from "./sale-history-list";
import { historyRows, historyTotal } from "./sale-history-model";

const sale = (
  n: number,
  overrides: Partial<SaleListEntryReadModel> = {}
): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:01.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: `0199c2d0-0000-7000-8000-000000001${String(n).padStart(3, "0")}`,
  itemCount: 1,
  occurredAt: "2026-10-14T12:00:00.000Z",
  occurredOn: "2026-10-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "219.90",
  ...overrides,
});

describe("historyTotal", () => {
  it("soma só as confirmadas, em centavos exatos", () => {
    const total = historyTotal([
      sale(1, { totalDue: "0.10" }),
      sale(2, { totalDue: "0.20" }),
      sale(3, { status: "cancelled", totalDue: "5000.00" }),
      sale(4, { status: "cancelled", totalDue: "1.00" }),
    ]);
    expect(total).toEqual({ totalText: "R$ 0,30" });
  });

  it("uma venda confirmada soma o próprio valor; só cancelada soma zero", () => {
    expect(historyTotal([sale(1, { totalDue: "1234.50" })]).totalText).toBe(
      "R$ 1.234,50"
    );
    expect(historyTotal([sale(1, { status: "cancelled" })]).totalText).toBe(
      "R$ 0,00"
    );
  });

  it("sem vendas é zero, e um valor ilegível vira null", () => {
    expect(historyTotal([])).toEqual({ totalText: "R$ 0,00" });
    expect(historyTotal([sale(1, { totalDue: "abc" })]).totalText).toBeNull();
  });
});

describe("o rodapé do Histórico", () => {
  const footer = (sales: SaleListEntryReadModel[]) => {
    const total = historyTotal(sales);
    return <ListTotalFooter count="" note="" value={total.totalText} />;
  };

  it("fica dentro do cartão da lista, depois das linhas, com o valor à direita em tabular-nums", () => {
    const sales = [sale(1), sale(2, { status: "cancelled" })];
    const html = renderToStaticMarkup(
      <SaleHistoryList
        footer={footer(sales)}
        offline={false}
        rows={historyRows({
          hasMore: false,
          list: "ready",
          listError: null,
          loadingMore: false,
          listKey: "k",
          moreError: null,
          refresh: "idle",
          sales,
        })}
      />
    );
    expect(html.indexOf("Total na tela")).toBeGreaterThan(
      html.lastIndexOf("</li>")
    );
    expect(html).toContain("R$ 219,90");
    expect(html).not.toContain("fica fora da soma");
    expect(html).toContain("text-right");
    expect(html).toContain("tabular-nums");
  });

  it("a linha da nota continua no DOM, vazia e com altura mínima", () => {
    const html = renderToStaticMarkup(footer([sale(1)]));
    expect(html).toContain('data-list-total-note=""');
    expect(html).toContain("min-h-5");
  });

  it("o rótulo é propriedade: sem ela é 'Total na tela' e sem (i), como em Despesas", () => {
    const html = renderToStaticMarkup(
      <ListTotalFooter count="2 despesas" note="" value="R$ 10,00" />
    );
    expect(html).toContain("Total na tela");
    expect(html).not.toContain('data-slot="help-tip"');
    expect(html).not.toContain('role="status"');
  });

  it("com o rótulo do período, o (i) fica preso à última palavra, dentro do mesmo parágrafo do rótulo", () => {
    const html = renderToStaticMarkup(
      <ListTotalFooter
        count="3 vendas"
        help={{ about: "Vendas líquidas do período", text: "texto do (i)" }}
        label="Vendas líquidas do período"
        value="R$ 123,40"
      />
    );
    expect(html).toContain("Vendas líquidas do ");
    expect(html).toContain("whitespace-nowrap");
    expect(html).toContain("Sobre Vendas líquidas do período");
    expect(html).not.toContain("Total na tela");
    const nowrap = html.slice(html.indexOf('<span class="whitespace-nowrap">'));
    expect(nowrap.indexOf("período")).toBeLessThan(
      nowrap.indexOf('data-slot="help-tip"')
    );
  });

  it("lendo, o valor é um esqueleto e nenhum valor em reais aparece", () => {
    const html = renderToStaticMarkup(
      <ListTotalFooter
        count=""
        label="Vendas líquidas do período"
        value={null}
        valueLoading
      />
    );
    expect(html).toContain("data-list-total-skeleton");
    expect(html).not.toContain("R$");
  });

  it("a frase do rodapé é um status na linha de nota, acima da nota das canceladas", () => {
    const html = renderToStaticMarkup(
      <ListTotalFooter
        count="1 venda"
        note="1 cancelada fica fora da soma."
        notice="Sem conexão. O total soma só as vendas guardadas neste aparelho."
        value="R$ 10,00"
      />
    );
    expect(html.match(/data-list-total-note/g)).toHaveLength(1);
    expect(html.indexOf('role="status"')).toBeLessThan(
      html.indexOf("1 cancelada fica fora da soma.")
    );
    expect(html).toContain("Sem conexão. O total soma só as vendas guardadas");
  });

  it("a região de status existe vazia sem aviso e traz o texto quando há aviso", () => {
    const markup = (notice: string) =>
      renderToStaticMarkup(
        <ListTotalFooter
          count="1 venda"
          note=""
          notice={notice}
          value="R$ 10,00"
        />
      );
    expect(markup("")).toContain('<p role="status"></p>');
    expect(markup("Não foi possível ler o total do período agora.")).toContain(
      '<p role="status">Não foi possível ler o total do período agora.</p>'
    );
  });
});
