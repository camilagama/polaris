// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TitleLine } from "../app-shell/screen-title";
import { ListBlock } from "../ui/list-block";
import { ListTotalFooter } from "../ui/list-total-footer";
import { historyFields } from "./sale-history-filters";
import { SaleHistoryList, SaleHistoryNoRows } from "./sale-history-list";
import { ReturnsHistory } from "./sale-detail-page";
import { CustomerHistory, type SaleCustomerLink } from "./sale-customer-panel";
import { SaleActionsMenu } from "./sale-actions-menu";
import type { HistoryRow, SaleDetailView } from "./sale-history-model";

const ROW = {
  backdated: false,
  customerInitials: "AS",
  customerText: "Ângela Souza",
  dateTimeText: "14/10/2026,\u00A009:00",
  detailHref: "/sales/detail?saleId=1",
  id: "1",
  itemCountText: "1 item",
  methodText: "Pix",
  returnsBadge: null,
  splitPayment: false,
  statusLabel: "Confirmada",
  statusTone: "confirmed",
  totalText: "R$ 219,90",
} as unknown as HistoryRow;

const REASON_TITLE = /font-medium[^>]*>Item com defeito/;
const DATE_SUPPORT = /text-muted-foreground text-xs[^>]*>15\/10\/2026/;
const NO_ACTION = () => undefined;
const TOTAL = <ListBlock.Total count="1 venda" value="R$ 219,90" />;

describe("Histórico: Carregar mais na moldura", () => {
  const html = renderToStaticMarkup(
    <SaleHistoryList
      footer={TOTAL}
      loadMore={<button type="button">Carregar mais</button>}
      offline={false}
      rows={[ROW]}
    />
  );

  it("fica depois da última linha e antes do total", () => {
    const row = html.indexOf("<li");
    const more = html.indexOf("data-list-block-more");
    const total = html.indexOf("data-list-total");
    expect(row).toBeGreaterThan(-1);
    expect(more).toBeGreaterThan(row);
    expect(total).toBeGreaterThan(more);
    expect(html).toContain("Carregar mais");
  });

  it("não desenha a faixa quando não há mais a carregar", () => {
    const without = renderToStaticMarkup(
      <SaleHistoryList footer={TOTAL} offline={false} rows={[ROW]} />
    );
    expect(without).not.toContain("data-list-block-more");
  });
});

describe("Histórico: esqueleto com a forma da linha", () => {
  it("tem o círculo, as duas barras e a barra do valor", () => {
    const html = renderToStaticMarkup(
      <SaleHistoryNoRows count="" state="loading" total={TOTAL} />
    );
    const row = html.split('class="divide-y divide-border"')[1] ?? "";
    const first = row.split("</div></div></div>")[0] ?? "";
    expect(first.match(/data-slot="skeleton"/g)).toHaveLength(4);
    expect(first).toContain("rounded-full");
    expect(first).toContain("w-16");
  });
});

describe("rodapé do total", () => {
  it("alinha o valor à primeira linha, não à última", () => {
    const html = renderToStaticMarkup(
      <ListTotalFooter count="3 vendas" value="R$ 111,80" />
    );
    expect(html).toContain("items-start");
    expect(html).not.toContain("items-end");
  });
});

describe("o motivo do bloqueio sem conexão é um só", () => {
  it("o filtro Produto vendido diz o que o item desligado do menu Ações já dizia", () => {
    const field = historyFields(true).find((entry) => entry.id === "query");
    expect(field?.disabledReason).toBe("Precisa de conexão");
  });
});

describe("Ações na linha do título", () => {
  const action = <button type="button">Ações</button>;

  it("com actionBeside o botão fica ao fim da linha do título e só desce quando não cabe", () => {
    const html = renderToStaticMarkup(
      <TitleLine action={action} actionBeside>
        <h1>Detalhe da venda</h1>
      </TitleLine>
    );
    expect(html).toContain("*:data-title-actions:ml-auto");
    expect(html).not.toContain("col-span-2");
  });

  it("sem ele a ação segue sob o título", () => {
    const html = renderToStaticMarkup(
      <TitleLine action={action}>
        <h1>Detalhe da venda</h1>
      </TitleLine>
    );
    expect(html).not.toContain("*:data-title-actions:ml-auto");
  });

  it("o gatilho do menu não ocupa a largura toda", () => {
    const html = renderToStaticMarkup(
      <SaleActionsMenu
        offer={{
          cancel: true,
          cancelBlockedReason: null,
          choose: null,
          linking: false,
          remove: false,
          return: false,
        }}
        onAction={NO_ACTION}
        online
        triggerRef={null}
      />
    );
    expect(html).not.toContain("w-full");
  });
});

describe("devoluções feitas", () => {
  const view = {
    returnsHistory: [
      {
        dateText: "15/10/2026,\u00A009:00",
        id: "r1",
        lines: [
          {
            key: "l1",
            label: "Calça jeans · 42",
            text: "Calça jeans · 42: 1 devolvida",
          },
        ],
        noteText: null,
        reasonText: "Item com defeito",
      },
    ],
  } as unknown as SaleDetailView;

  it("o motivo é o título e a data fica na linha de apoio, à direita", () => {
    const html = renderToStaticMarkup(<ReturnsHistory view={view} />);
    const reason = html.indexOf("Item com defeito");
    const date = html.indexOf("15/10/2026,\u00A009:00");
    expect(reason).toBeGreaterThan(-1);
    expect(date).toBeGreaterThan(reason);
    expect(html).toMatch(REASON_TITLE);
    expect(html).not.toContain("<strong");
    expect(html).toMatch(DATE_SUPPORT);
  });
});

describe("histórico do cliente da venda", () => {
  const link = {
    history: [
      {
        dateText: "14/10/2026,\u00A009:05",
        key: "h1",
        text: "Cliente associado: Ângela Souza",
        version: 1,
      },
    ],
  } as unknown as SaleCustomerLink;

  it("é a mesma peça, com o mesmo título, em bloco próprio e como subtítulo", () => {
    const framed = renderToStaticMarkup(<CustomerHistory framed link={link} />);
    const inline = renderToStaticMarkup(<CustomerHistory link={link} />);
    for (const html of [framed, inline]) {
      expect(html).toContain("Histórico do cliente da venda");
      expect(html.toLowerCase()).not.toContain("atribuição");
      expect(html).toContain("Cliente associado: Ângela Souza");
    }
    expect(framed).toContain('aria-labelledby="sale-attribution-title"');
    expect(inline).not.toContain('aria-labelledby="sale-attribution-title"');
  });

  it("sem versões não desenha nada", () => {
    const html = renderToStaticMarkup(
      <CustomerHistory
        framed
        link={{ history: [] } as unknown as SaleCustomerLink}
      />
    );
    expect(html).toBe("");
  });
});
