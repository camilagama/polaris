import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  type AdjustmentDraft,
  createBlankSaleForm,
  evaluateSaleForm,
  type ItemDraft,
  joinSaleDate,
  MAX_SALE_ITEMS,
  type SaleFormState,
  saleExtrasSummary,
  splitSaleDate,
  stockLineText,
  stockView,
  timeOfDay,
} from "./sale-form-model";
import { MediaThumbsFlagProvider } from "../lib/media-thumbs-flag";
import { chosenSaleCount } from "./sale-draft-restore";
import { AddItemButton, ItemEditor, ItemsCount } from "./sale-item-editor";
import { PaymentSection } from "./sale-payment-section";
import { SummaryPanel } from "./sale-summary-panel";
import { pickerView, storeHasNothingToSell } from "./sale-variant-picker-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;
const NO_SPLIT = {
  blocker: null,
  evaluation: null,
  handlers: {
    onAcknowledgeSecondReview: noop,
    onAction: noop,
    onEnd: noop,
    onFirstAmountChange: noop,
    onSecondAmountChange: noop,
    onSecondAnticipationChange: noop,
    onSecondInstallmentPlanChange: noop,
    onSecondInstallmentsChange: noop,
    onSecondMethodChange: noop,
    onSecondProfileChange: noop,
    onStart: noop,
  },
};
const COUNT_SLOT = 'data-slot="items-count"';
const variantId = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(2026, 10, 3, 14, 5);
const chosenItem: ItemDraft = {
  chargedUnitPrice: "49,90",
  draftId: "d1",
  label: "Camiseta · Preta",
  listedUnitPrice: "59,90",
  productId: "11111111-1111-4111-8111-111111111111",
  quantity: "1",
  variantId,
};
const blankItem: ItemDraft = {
  ...chosenItem,
  chargedUnitPrice: "",
  label: "",
  listedUnitPrice: "",
  productId: "",
  variantId: "",
};

function renderItem(item: ItemDraft, canRemove = true): string {
  return renderToStaticMarkup(
    <ItemEditor
      canAdjustStock
      canRemove={canRemove}
      errors={{}}
      index={1}
      item={item}
      localSearch={undefined}
      onChange={noop}
      onPick={noop}
      onRemove={noop}
      organizationId="org"
      priceHint={null}
      stock={{
        [variantId]: {
          status: "ready",
          value: {
            movingAverageCost: "12.000000",
            quantity: 6,
            variantId,
            version: 1,
          },
        },
      }}
      stockWarning={undefined}
      summaryLine={undefined}
    />
  );
}

const BARE_ESCOLHA = />Escolha</;
const CONTROL_TAG = /<(?:input|button)[^>]*>/g;
const ID_ATTRIBUTE = /\sid="([^"]+)"/;
const SUPPORT_LINE = /<p class="([^"]*)"><span[^>]*role="status"/;

/** The classes of the line of the balance, which place it in a column of the item. */
function supportLineClasses(html: string): string[] {
  return SUPPORT_LINE.exec(html)?.[1]?.split(" ") ?? [];
}

describe("o item da venda, enxuto", () => {
  it("antes da escolha, só a busca: nem quantidade nem preços, e a lista fechada", () => {
    const html = renderItem(blankItem);
    expect(html).toContain("Produto ou variante");
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Quantidade");
    expect(html).not.toContain("Preço cobrado");
    expect(html).not.toContain("Preço de tabela");
    expect(html).not.toContain("Variantes encontradas");
    expect(html).toContain('aria-label="Remover item 2"');
  });

  it("escolhida: uma linha com a marca, o saldo curto e Trocar; quantidade e preços abaixo", () => {
    const html = renderItem(chosenItem);
    expect(html).not.toContain("Produto ou variante");
    expect(html).toContain("lucide-circle-check");
    expect(html).toContain(">Camiseta · Preta</span>");
    expect(html).toContain(">Saldo 6</span>");
    expect(html).toContain(
      'Custo médio: <span class="whitespace-nowrap tabular-nums">R$ 12,00</span>.'
    );
    expect(html).toContain(
      'Trocar<span class="sr-only"> variante de Camiseta · Preta</span>'
    );
    expect(html.indexOf("Trocar")).toBeLessThan(html.indexOf("Quantidade"));
    expect(html).toContain("Preço cobrado");
  });

  it("os botões repetidos por item levam o nome do produto", () => {
    const html = renderItem(chosenItem);
    expect(html).toContain('aria-label="Remover Camiseta · Preta"');
    expect(html).toContain(
      'aria-label="Menos uma unidade de Camiseta · Preta"'
    );
    expect(html).toContain('aria-label="Mais uma unidade de Camiseta · Preta"');
  });

  it("o saldo é curto quando é só número; zero, erro e leitura em curso dizem a frase inteira", () => {
    const ok = stockView(
      {
        status: "ready",
        value: {
          movingAverageCost: null,
          quantity: 1234,
          variantId,
          version: 1,
        },
      },
      true
    );
    expect(ok && stockLineText(ok)).toBe("Saldo 1.234");
    const zero = stockView(
      {
        status: "ready",
        value: { movingAverageCost: null, quantity: 0, variantId, version: 1 },
      },
      true
    );
    expect(zero && stockLineText(zero)).toBe(
      "Sem estoque: saldo 0. Para vender, dê entrada no estoque."
    );
    const loading = stockView({ status: "loading" }, true);
    expect(loading && stockLineText(loading)).toBe("Consultando estoque…");
  });
});

function renderItemsChrome(form: SaleFormState): string {
  const chosen = chosenSaleCount(form);
  const total = form.items.length;
  return renderToStaticMarkup(
    <>
      <ItemsCount count={chosen} />
      <AddItemButton chosen={chosen.lines} onAdd={noop} total={total} />
    </>
  );
}

describe("o contador e o Adicionar item da venda", () => {
  const ids = () => {
    let next = 0;
    return () => {
      next += 1;
      return `draft-${next}`;
    };
  };

  it("venda vazia: sem 'N linhas · M unidades', sem Adicionar item e sem linha reservada do contador", () => {
    const html = renderItemsChrome(createBlankSaleForm(ids()));
    expect(html).toBe("");
    expect(html).not.toContain("Adicionar");
    expect(html).not.toContain("<button");
  });

  it("com o primeiro produto escolhido, aparecem '1 linha · 1 unidade' e Adicionar item", () => {
    const blank = createBlankSaleForm(ids());
    const form: SaleFormState = {
      ...blank,
      items: [{ ...chosenItem, draftId: "d1" }],
    };
    const html = renderItemsChrome(form);
    expect(html).toContain(">1 linha · 1 unidade<");
    expect(html).toContain(COUNT_SLOT);
    expect(html).not.toContain("card-description");
    expect(html).toContain("Adicionar item");
  });

  it("com variante escolhida, 'Adicionar item' é a última linha da lista: a peça tracejada de largura toda", () => {
    const form: SaleFormState = {
      ...createBlankSaleForm(ids()),
      items: [{ ...chosenItem, draftId: "d1" }],
    };
    const html = renderItemsChrome(form);
    expect(html).toContain("border-dashed");
    expect(html).toContain("w-full");
    expect(html).toContain("min-h-ctl-lg");
    expect(html).toContain("Adicionar item</button>");
    expect(html).not.toContain("justify-self-start");
    expect(html).not.toContain('disabled=""');
  });

  it("com 50 itens o 'Adicionar item' fica desligado e continua tracejado", () => {
    const items = Array.from({ length: MAX_SALE_ITEMS }, (_, index) => ({
      ...chosenItem,
      draftId: `d${index}`,
    }));
    const html = renderToStaticMarkup(
      <AddItemButton chosen={items.length} onAdd={noop} total={items.length} />
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain("border-dashed");
    expect(html).toContain("Adicionar item");
  });

  it("sem variante escolhida não desenha nada", () => {
    expect(
      renderToStaticMarkup(<AddItemButton chosen={0} onAdd={noop} total={1} />)
    ).toBe("");
  });

  it("1 escolhida e 1 linha vazia: o contador diz '1 linha · 1 unidade'", () => {
    const form: SaleFormState = {
      ...createBlankSaleForm(ids()),
      items: [
        { ...chosenItem, draftId: "d1" },
        { ...blankItem, draftId: "d2" },
      ],
    };
    const html = renderItemsChrome(form);
    expect(html).toContain(">1 linha · 1 unidade<");
    expect(html).not.toContain(">2 linhas · 2 unidades<");
    expect(html).toContain("Adicionar item");
  });

  it("2 escolhidas e 1 linha vazia: o contador diz '2 linhas · 2 unidades' e o botão segue ligado", () => {
    const form: SaleFormState = {
      ...createBlankSaleForm(ids()),
      items: [
        { ...chosenItem, draftId: "d1" },
        { ...chosenItem, draftId: "d2" },
        { ...blankItem, draftId: "d3" },
      ],
    };
    const html = renderItemsChrome(form);
    expect(html).toContain(">2 linhas · 2 unidades<");
    expect(html).not.toContain(">3 linhas · 3 unidades<");
    expect(html).toContain("Adicionar item");
    expect(html).not.toContain('disabled=""');
  });

  it("conta as unidades, não só as linhas: 2 linhas de 3 e 2 unidades dizem '2 linhas · 5 unidades', e o leitor ouve o mesmo", () => {
    const form: SaleFormState = {
      ...createBlankSaleForm(ids()),
      items: [
        { ...chosenItem, draftId: "d1", quantity: "3" },
        { ...chosenItem, draftId: "d2", quantity: "2" },
        { ...blankItem, draftId: "d3", quantity: "9" },
      ],
    };
    const html = renderItemsChrome(form);
    expect(html).toContain(
      '<span aria-hidden="true">2 linhas · 5 unidades</span>'
    );
    expect(html).toContain('<span class="sr-only">2 linhas, 5 unidades</span>');
    expect(html).not.toContain(" itens<");
  });

  it("uma quantidade vazia ou inválida soma zero unidades, sem derrubar a conta", () => {
    const form: SaleFormState = {
      ...createBlankSaleForm(ids()),
      items: [
        { ...chosenItem, draftId: "d1", quantity: "4" },
        { ...chosenItem, draftId: "d2", quantity: "" },
        { ...chosenItem, draftId: "d3", quantity: "abc" },
      ],
    };
    expect(chosenSaleCount(form)).toEqual({ lines: 3, units: 4 });
  });

  it("só linhas vazias: o contador fica sem texto e não é região viva", () => {
    const form: SaleFormState = {
      ...createBlankSaleForm(ids()),
      items: [
        { ...blankItem, draftId: "d1" },
        { ...blankItem, draftId: "d2" },
      ],
    };
    const html = renderItemsChrome(form);
    expect(html).not.toContain(COUNT_SLOT);
    expect(html).not.toContain("aria-live");
    expect(html).not.toContain('role="status"');
  });
});

describe("o erro antes da escolha", () => {
  it("só pede o produto: quantidade e preços, que não aparecem, não contam como campos a corrigir", () => {
    const blank = createBlankSaleForm(() => "d1");
    const evaluation = evaluateSaleForm(
      blank,
      { profiles: [], stock: {} },
      { now: NOW, showRequired: true }
    );
    expect(
      Object.keys(evaluation.errors).filter((key) => key.startsWith("item:"))
    ).toEqual(["item:d1:product"]);
  });
});

describe("a loja sem nada para vender", () => {
  it("diz sob o campo; a busca sem resultado diz dentro da lista", () => {
    const empty = {
      status: "ready",
      value: { entries: [], more: false },
    } as const;
    expect(storeHasNothingToSell(pickerView(empty, ""))).toBe(true);
    expect(storeHasNothingToSell(pickerView(empty, "xyz"))).toBe(false);
    expect(storeHasNothingToSell(pickerView({ status: "loading" }, ""))).toBe(
      false
    );
  });
});

describe("Data e ajustes numa linha fechada", () => {
  const form = createBlankSaleForm(() => "d1");

  it("Agora · Sem ajuste; com data e ajustes, o que foi escolhido", () => {
    expect(saleExtrasSummary(form, false)).toBe("Agora · Sem ajuste");
    const dated: SaleFormState = {
      ...form,
      adjustments: [
        { draftId: "a1", kind: "discount", value: "5", valueType: "fixed" },
      ],
      occurredAtLocal: "2026-11-02T09:30",
    };
    expect(saleExtrasSummary(dated, false)).toBe(
      "02/11/2026, 09:30 · 1 ajuste"
    );
    expect(
      saleExtrasSummary(
        { ...dated, adjustments: [...dated.adjustments, ...dated.adjustments] },
        false
      )
    ).toBe("02/11/2026, 09:30 · 2 ajustes");
    // sem conexão a venda fica com a hora de agora: a data digitada não vale
    expect(saleExtrasSummary(dated, true)).toBe("Agora · 1 ajuste");
  });

  it("o dia do DatePicker e a hora digitada viram um texto só, e voltam", () => {
    expect(joinSaleDate("2026-11-02", "09:30")).toBe("2026-11-02T09:30");
    expect(joinSaleDate("", "")).toBe("");
    expect(splitSaleDate("2026-11-02T09:30")).toEqual({
      day: "2026-11-02",
      time: "09:30",
    });
    expect(splitSaleDate("")).toEqual({ day: "", time: "" });
    expect(splitSaleDate(joinSaleDate("2026-11-02", ""))).toEqual({
      day: "2026-11-02",
      time: "",
    });
    expect(timeOfDay(NOW)).toBe("14:05");
  });

  it("um dia sem hora é recusado com a mensagem da data", () => {
    const evaluation = evaluateSaleForm(
      { ...form, occurredAtLocal: joinSaleDate("2026-11-02", "") },
      { profiles: [], stock: {} },
      { now: NOW, showRequired: false }
    );
    expect(evaluation.errors.occurredAt).toBe(
      "Informe uma data e hora válidas."
    );
  });

  function renderPayment(
    state: SaleFormState,
    offline: boolean,
    errors: Record<string, string> = {}
  ): string {
    return renderToStaticMarkup(
      <PaymentSection
        disabled={false}
        errors={errors}
        form={state}
        offline={offline}
        onAcknowledgeReview={noop}
        onAddAdjustment={noop}
        onAdjustmentChange={noop}
        onAnticipationChange={noop}
        onDateChange={noop}
        onInstallmentPlanChange={noop}
        onInstallmentsChange={noop}
        onMethodChange={noop}
        onProfileChange={noop}
        onRemoveAdjustment={noop}
        onRetry={noop}
        profileOptions={[]}
        profilesView={{
          kind: "empty",
          message: "Nenhuma forma de receber ativa.",
        }}
        singlePaymentText="Um pagamento só."
        split={NO_SPLIT}
        timezone="America/Sao_Paulo"
      />
    );
  }

  it("fechada: a linha e Alterar, sem o campo de data nem Adicionar ajuste, e sem datetime-local", () => {
    const html = renderPayment(form, false);
    expect(html).toContain("Agora · Sem ajuste");
    expect(html).toContain(
      'Alterar<span class="sr-only"> data e ajustes</span>'
    );
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Adicionar ajuste");
    expect(html).not.toContain("datetime-local");
  });

  it("Adicionar ajuste é a última linha da lista, de largura toda e borda tracejada (AddRowButton)", () => {
    const html = renderPayment(
      {
        ...form,
        adjustments: [
          { draftId: "a1", kind: "discount", value: "5", valueType: "fixed" },
        ],
      },
      false
    );
    const button = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)]
      .map((match) => match[0])
      .find((markup) => markup.includes("Adicionar ajuste"));
    expect(button).toBeDefined();
    expect(button).toContain("border-dashed");
    expect(button).toContain("w-full");
    expect(button).not.toContain("self-start");
    expect(html.lastIndexOf("Ajuste 1")).toBeLessThan(
      html.indexOf("Adicionar ajuste")
    );
  });

  it("a hora digitada sem ':' vale, e o erro de hora fica no campo Hora, não no Dia", () => {
    const typed = {
      ...form,
      occurredAtLocal: joinSaleDate("2026-11-02", "930"),
    };
    expect(saleExtrasSummary(typed, false)).toBe(
      "02/11/2026, 09:30 · Sem ajuste"
    );
    const message = "Informe uma data e hora válidas.";
    const invalidIds = (html: string) =>
      [...html.matchAll(CONTROL_TAG)]
        .map((tag) => tag[0])
        .filter((tag) => tag.includes('aria-invalid="true"'))
        .map((tag) => ID_ATTRIBUTE.exec(tag)?.[1]);
    const badTime = renderPayment(
      { ...form, occurredAtLocal: joinSaleDate("2026-11-02", "9") },
      false,
      { occurredAt: message }
    );
    expect(invalidIds(badTime)).toEqual(["sale-occurred-time"]);
    expect(badTime).toContain(message);
    const future = renderPayment(
      { ...form, occurredAtLocal: joinSaleDate("2026-11-02", "23:59") },
      false,
      { occurredAt: "A data e hora da venda não podem estar no futuro." }
    );
    expect(invalidIds(future)).toEqual(["sale-occurred-day"]);
  });

  it("aberta ao montar quando a venda já tem ajuste ou data (o rascunho que volta)", () => {
    const withAdjustment = renderPayment(
      {
        ...form,
        adjustments: [
          { draftId: "a1", kind: "discount", value: "5", valueType: "fixed" },
        ],
      },
      false
    );
    expect(withAdjustment).toContain('aria-expanded="true"');
    expect(withAdjustment).toContain("Ajuste 1");
    const dated = renderPayment(
      { ...form, occurredAtLocal: "2026-11-02T09:30" },
      false
    );
    expect(dated).toContain('aria-expanded="true"');
  });

  it("o campo de valor do ajuste diz só Valor ou Percentual: a unidade é o addon, não o rótulo", () => {
    const withAdjustment = (valueType: "fixed" | "percentage") =>
      renderPayment(
        {
          ...form,
          adjustments: [
            { draftId: "a1", kind: "discount", value: "", valueType },
          ],
        },
        false
      );
    const fixed = withAdjustment("fixed");
    expect(fixed).toContain(">Valor</label>");
    expect(fixed).toContain(">R$<");
    expect(fixed).not.toContain("Valor (R$)");
    expect(fixed).toContain('placeholder="Ex.: 15,00"');
    const percentage = withAdjustment("percentage");
    expect(percentage).toContain(">Percentual</label>");
    expect(percentage).toContain(">%<");
    expect(percentage).not.toContain("Percentual (%)</label>");
    expect(percentage).toContain('placeholder="Ex.: 2,5"');
  });

  it("a data e hora da venda leva o selo Opcional, não o parêntese", () => {
    const html = renderPayment(
      { ...form, occurredAtLocal: "2026-11-02T09:30" },
      false
    );
    expect(html).toContain(
      'Data e hora da venda <span class="font-normal text-muted-foreground">Opcional</span>'
    );
    expect(html).not.toContain("(opcional)");
  });

  it("com Sem perfil já escolhido numa loja sem perfil, sem o parágrafo do vazio", () => {
    const html = renderPayment(
      {
        ...form,
        profile: { choice: "none", reviewNotice: null, seenVersion: null },
      },
      false
    );
    expect(html).not.toContain("Nenhuma forma de receber ativa.");
    expect(renderPayment(form, false)).toContain(
      "Nenhuma forma de receber ativa."
    );
  });

  it("os seletores dizem o que se escolhe: Escolha uma forma de receber e Escolha como informar, nunca Escolha uma opção", () => {
    const html = renderPayment(
      {
        ...form,
        adjustments: [
          {
            draftId: "a1",
            kind: "discount",
            value: "",
            // o tipo nunca fica vazio na tela; vazio aqui só faz o placeholder aparecer no HTML
            valueType: "" as AdjustmentDraft["valueType"],
          },
        ],
      },
      false
    );
    expect(html).toContain("Escolha uma forma de receber");
    expect(html).toContain("Escolha como informar");
    expect(html).not.toContain("Escolha uma opção");
    expect(html).not.toMatch(BARE_ESCOLHA);
  });
});

describe("o Resumo só mostra o que já foi escolhido", () => {
  function renderSummary(state: SaleFormState): string {
    const evaluation = evaluateSaleForm(
      state,
      { profiles: [], stock: {} },
      { now: NOW, showRequired: false }
    );
    return renderToStaticMarkup(
      <SummaryPanel
        errors={evaluation.errors}
        evaluation={evaluation}
        offline={false}
        onDiscardCancel={noop}
        onDiscardConfirm={noop}
        onDiscardRequest={noop}
        onKeepOnDevice={undefined}
        onRefresh={noop}
        showRequired={false}
        submission={{ phase: "idle" }}
        summary={evaluation.summary}
      />
    );
  }

  it("nada escolhido: nem data, nem pagamento, nem perfil, nem prévia, nem 'ainda não escolhido'", () => {
    const html = renderSummary(createBlankSaleForm(() => "d1"));
    expect(html).not.toContain("não escolhida");
    expect(html).not.toContain("Data e hora da venda");
    expect(html).not.toContain(">Pagamento<");
    expect(html).not.toContain("Forma de receber");
    expect(html).not.toContain("Prévia de taxas e prazo");
    expect(html).not.toContain(">Ajustes<");
  });

  it("com método, perfil e data: cada um na sua linha", () => {
    const base = createBlankSaleForm(() => "d1");
    const html = renderSummary({
      ...base,
      occurredAtLocal: "2026-11-02T09:30",
      payment: { ...base.payment, method: "pix" },
      profile: { choice: "none", reviewNotice: null, seenVersion: null },
    });
    expect(html).toContain("Data e hora da venda");
    expect(html).toContain(">Pagamento<");
    expect(html).toContain("Pix");
    expect(html).toContain("Forma de receber");
    expect(html).toContain("Não informada");
  });
});

describe("a capa do produto no item escolhido", () => {
  const COVER = "0199c2d0-0000-7000-8000-0000000000c1";
  const withCost = {
    [variantId]: {
      status: "ready" as const,
      value: {
        movingAverageCost: "12.000000",
        quantity: 6,
        variantId,
        version: 1,
      },
    },
  };
  const editor = (cover?: string | null) => (
    <ItemEditor
      canAdjustStock
      canRemove
      cover={cover}
      errors={{}}
      index={0}
      item={chosenItem}
      localSearch={undefined}
      onChange={noop}
      onPick={noop}
      onRemove={noop}
      organizationId="org"
      priceHint={null}
      stock={withCost}
      stockWarning={undefined}
      summaryLine={undefined}
    />
  );
  const on = (cover?: string | null) =>
    renderToStaticMarkup(
      <MediaThumbsFlagProvider value>{editor(cover)}</MediaThumbsFlagProvider>
    );
  const off = (cover?: string | null) => renderToStaticMarkup(editor(cover));

  it("sem a flag, o item é o de hoje: nenhuma caixa, mesmo com a capa conhecida", () => {
    const html = off(COVER);
    expect(html).not.toContain("data-thumbnail");
    expect(html).not.toContain("size-8 rounded-sm");
    expect(html).toContain("items-start");
    expect(html).toContain("mt-0.5");
    expect(supportLineClasses(html)).toContain("col-start-2");
    expect(html).toBe(off(undefined));
  });

  it("com a flag, a caixa de 32 px fica antes da marca, com as iniciais do produto, e a linha de baixo recua", () => {
    const html = on(COVER);
    expect(html).toContain("size-8 rounded-sm");
    expect(html).toContain('data-thumbnail="marker"');
    expect(html).toContain(">CA<");
    expect(html.indexOf("data-thumbnail")).toBeLessThan(
      html.indexOf("Camiseta · Preta")
    );
    expect(html).toContain("items-center");
    expect(supportLineClasses(html)).toContain("col-start-3");
    expect(html).not.toContain("<img");
  });

  it("com a flag e sem capa conhecida ou sem imagem, a caixa existe do mesmo jeito, com o marcador", () => {
    for (const cover of [undefined, null]) {
      const html = on(cover);
      expect(html, String(cover)).toContain('data-thumbnail="marker"');
      expect(html, String(cover)).toContain("size-8 rounded-sm");
    }
    expect(on(undefined)).toBe(on(null));
  });

  it("a caixa é decorativa: não entra nos nomes dos botões nem no texto do item", () => {
    const html = on(COVER);
    expect(html).toContain('aria-label="Mais uma unidade de Camiseta · Preta"');
    expect(html).toContain('aria-label="Remover Camiseta · Preta"');
  });
});
