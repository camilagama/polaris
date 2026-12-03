// @vitest-environment happy-dom
import { cleanup, render as renderInDom } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RadioGroup, RadioGroupItem } from "@/ui/radio-group";
import {
  createBlankSaleForm,
  type FeePreview,
  selectItemProduct,
  selectItemVariant,
  startSplit,
  type SaleFormState,
  type SplitEvaluation,
  updateItem,
} from "./sale-form-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { SaleDraftBar } = await import("./sale-draft-bar");
const { PaymentSection } = await import("./sale-payment-section");
const { SummaryPanel } = await import("./sale-summary-panel");
const { idleSubmission } = await import("./sale-form-model");

afterEach(cleanup);

const noop = () => undefined;
const REASON =
  /<span class="([^"]*)" id="([^"]*)">Adicione um item para dividir o pagamento\.<\/span>/;
const PART_LEGEND = /<legend[^>]*>Parte [12]<\/legend>/;
const CLASS_OF = /class="([^"]*)"/;
const RADIO_GROUP =
  /data-slot="radio-group"[^>]*class="([^"]*)"|class="([^"]*)"[^>]*data-slot="radio-group"/;
const SUPPORT_PLAN =
  /<p class="[^"]*text-support[^"]*">Parcelado pelo lojista<\/p>/;
const RADIO_ITEMS = /<span[^>]*data-slot="radio-group-item"[^>]*>/g;
const EMPTY_BLOCKER = "Adicione um item para dividir o pagamento.";
const SPLIT_HANDLERS = {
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
};

function renderPayment(
  form: SaleFormState,
  blocker: string | null = null
): string {
  return renderToStaticMarkup(
    <PaymentSection
      disabled={false}
      errors={{}}
      form={form}
      offline={false}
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
      profilesView={{ kind: "empty", message: "Nenhum perfil." }}
      singlePaymentText=""
      split={{ blocker, evaluation: null, handlers: SPLIT_HANDLERS }}
      timezone="America/Sao_Paulo"
    />
  );
}

describe("Dividir pagamento desligado", () => {
  it("o motivo fica à vista sob o botão, em texto de apoio, e liga ao botão por aria-describedby", () => {
    const html = renderPayment(
      createBlankSaleForm(() => "d1"),
      EMPTY_BLOCKER
    );
    const reason = html.match(REASON);
    expect(reason).not.toBeNull();
    expect(reason?.[1]).toContain("text-support");
    expect(reason?.[1]).not.toContain("sr-only");
    expect(html).toContain(`aria-describedby="${reason?.[2]}"`);
    expect(html).toContain('aria-disabled="true"');
  });

  it("ligado, não traz motivo nenhum", () => {
    expect(renderPayment(createBlankSaleForm(() => "d1"))).not.toContain(
      EMPTY_BLOCKER
    );
  });
});

describe("as partes da venda dividida", () => {
  function splitForm(): SaleFormState {
    let form = createBlankSaleForm(() => "d1");
    form = selectItemProduct(
      form,
      "d1",
      "11111111-1111-4111-8111-111111111111"
    );
    form = selectItemVariant(
      form,
      "d1",
      "22222222-2222-4222-8222-222222222222",
      "Camiseta"
    );
    form = updateItem(form, "d1", { quantity: "1" });
    return startSplit(form);
  }

  it("cada parte é um grupo no fundo cinza, sem borda e sem legenda de fieldset", () => {
    const html = renderPayment(splitForm());
    for (const ordinal of [1, 2]) {
      const group = new RegExp(
        `<div[^>]*aria-labelledby="sale-part-${ordinal}-title"[^>]*>`
      ).exec(html)?.[0];
      expect(group, `Parte ${ordinal}`).toBeDefined();
      expect(group).toContain('data-slot="inset-block"');
      expect(group).toContain('role="group"');
      const classes = CLASS_OF.exec(group ?? "")?.[1] ?? "";
      expect(classes).toContain("bg-muted");
      expect(classes.split(" ").some((name) => name.startsWith("border"))).toBe(
        false
      );
      expect(html).toContain(`id="sale-part-${ordinal}-title"`);
    }
    expect(html).not.toContain('data-slot="field-group"');
    expect(html).not.toMatch(PART_LEGEND);
  });
});

describe("Venda em andamento e Limpar venda", () => {
  it("ficam juntas a partir de md e nas pontas abaixo dele", () => {
    const { container } = renderInDom(
      <SaleDraftBar
        canClear
        count={{ lines: 1, units: 1 }}
        newDayNotice={null}
        notice={null}
        onClear={noop}
        open
      />
    );
    const row = container.querySelector('[role="status"]')?.parentElement;
    expect(row?.className).toContain("justify-between");
    expect(row?.className).toContain("md:justify-start");
    expect(row?.textContent).toContain("Limpar venda");
  });
});

describe("o grupo de escolha inválido", () => {
  it("o anel é do grupo e os rádios guardam a borda do campo", () => {
    const html = renderToStaticMarkup(
      <RadioGroup aria-invalid>
        <RadioGroupItem value="a" />
        <RadioGroupItem value="b" />
      </RadioGroup>
    );
    const group = html.match(RADIO_GROUP);
    expect(group?.[1] ?? group?.[2]).toContain(
      "aria-invalid:outline-destructive/50"
    );
    const items = html.match(RADIO_ITEMS) ?? [];
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item).toContain("border-input");
      expect(item).not.toContain(
        "group-aria-invalid/radio-group:border-destructive"
      );
    }
  });
});

const PREVIEW: FeePreview = {
  anticipation: { text: "não se aplica", tone: "not_applicable" },
  feeCents: 438n,
  processing: {
    breakdown: { amount: "R$ 4,38", formula: "R$ 0,50 + 2,99% da parte" },
    text: "R$ 4,38 (R$ 0,50 + 2,99% da parte)",
    tone: "known",
  },
  profileText: "Maquininha",
  ruleMatched: true,
  ruleText: "Crédito 3x",
  settlementText: "30 dias",
  withoutProfile: false,
};

const SPLIT: SplitEvaluation = {
  balance: null,
  feesTotal: { text: "R$ 4,38", tone: "known" },
  mismatchKey: null,
  partPreviews: [null, PREVIEW],
  parts: [
    { amountText: "R$ 100,00", methodText: "Pix", support: null, title: "Pix" },
    {
      amountText: "R$ 200,00",
      methodText: "Cartão de crédito · 3x · Parcelado pelo lojista",
      support: "Parcelado pelo lojista",
      title: "Crédito 3x",
    },
  ],
  totalChangedNotice: null,
};

function renderSummary(): string {
  return renderToStaticMarkup(
    <SummaryPanel
      errors={{}}
      evaluation={
        {
          dateText: "agora",
          errors: {},
          feePreview: null,
          methodText: "Pix + Cartão de crédito",
          occurredAtOverride: null,
          profileText: "",
          split: SPLIT,
          summary: null,
        } as unknown as Parameters<typeof SummaryPanel>[0]["evaluation"]
      }
      offline={false}
      onDiscardCancel={noop}
      onDiscardConfirm={noop}
      onDiscardRequest={noop}
      onKeepOnDevice={undefined}
      onRefresh={noop}
      showRequired={false}
      submission={idleSubmission}
      summary={null}
    />
  );
}

describe("o Resumo da venda dividida", () => {
  it("uma linha por parte com o nome curto e o valor, e quem parcela em linha de apoio", () => {
    const html = renderSummary();
    expect(html).toContain("Parte 1 · Pix</dt>");
    expect(html).toContain("Parte 2 · Crédito 3x</dt>");
    expect(html).not.toContain("Cartão de crédito");
    expect(html).toMatch(SUPPORT_PLAN);
  });

  it("perfil, taxa e prazo ficam recolhidos atrás de 'Ver taxas e prazo'", () => {
    const html = renderSummary();
    expect(html).toContain("Ver taxas e prazo");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Taxa de processamento");
    expect(html).not.toContain("Perfil de pagamento");
    expect(html).not.toContain(">30 dias<");
  });

  it("a soma das taxas continua à vista", () => {
    expect(renderSummary()).toContain("Taxas das duas partes");
  });
});
